/**
 * The automatic privacy check of chat messages. A public chat whose message
 * (check 1, before the turn uses it) or reply (check 2, after it is saved)
 * looks like private data to the Decisions model becomes private, so its
 * title, compaction, memory, push notices and later turns only reach trusted
 * providers. See classify.ts for the classifier; this module decides when to
 * ask it and what an answer does.
 *
 * Rules:
 * - It only ever makes a chat private, never public.
 * - A failed, timed-out or paused check leaves the chat as it is (fails open).
 *   A message whose check 1 times out reaches the chat's model unchecked; a
 *   late "yes" still marks the chat, which protects everything after the turn.
 * - A chat a person made public after it was marked (private_dismissed_at) is
 *   left alone, as are coding chats, which can never be private.
 * - Each checked text is recorded with its hash, so it is checked once.
 * - Degraded (no trusted Decisions model, or checks paused): with Presidio set
 *   up, the text is still checked by Presidio alone. Its hits make the chat
 *   private; finding nothing proves nothing, so that result isn't recorded
 *   and the chat hears only what it would without Presidio.
 *
 * Every check that runs tells the chat as it goes (`conversation.privacy_check`
 * events: checking → clear | private | failed, with `late` in between when it
 * runs out of time), so the person sees what is being checked and what came
 * of it. Skips that check nothing publish nothing.
 *
 * Readers of a chat's private flag after a turn await `settledChatCheck`
 * first: title and compaction (chat/service.ts), agent events
 * (agents/events.ts), push notices (push/notices.ts) and the next turn
 * (prepareTurn). Tools only run inside a turn, after that. Chat search's
 * public scope leaves out chats in `inFlightChatChecks()`.
 */
import { createHash } from 'node:crypto';
import type { PrivacyCheckKind, PrivacyCheckState, UnreadAttachment } from '$lib/types.js';
import type { Db } from '../db/index.js';
import { getCodingConversation } from '../db/repo/coding-conversations.js';
import { publishServerEvent } from '../events/bus.js';
import { createLogger } from '../logger.js';
import { privatePlaceholderTitle } from './background.js';
import {
	CHAT_PROFILE,
	canClassify,
	classificationWindows,
	classifySensitive,
	privateReasonFor
} from './classify.js';
import { chatCheckTimeoutMs, isChatDetectionEnabled, isPrivateDataEnabled } from './feature.js';
import { clearInFlightChecks, markCheckDone, markCheckRunning } from './in-flight.js';
import { detectWithPresidio, getPresidioUrl } from './presidio.js';

const log = createLogger('privacy');

/** Failures in a row after which checks pause. */
export const BREAKER_FAILURES = 3;
/** How long checks pause then (ms). */
export const BREAKER_PAUSE_MS = 5 * 60 * 1000;
/**
 * Failures this close together count as one: a burst of checks that fail at
 * once (a local model being swapped out) is one hiccup, not a model that is down.
 */
export const BREAKER_WINDOW_MS = 5000;
/** A failed classification is tried once more after this long (a model loading). */
const RETRY_DELAY_MS = 1000;
/** Texts shorter than this (non-space characters) aren't worth a call ("ok", "yes"). */
const MIN_CHARS = 4;

export type ChatCheckKind = PrivacyCheckKind;

export interface ChatCheckInput {
	/** The stored message the text belongs to (the record's key). */
	messageId: string;
	/** Everything to check: the message's text, its context and text attachments. */
	text: string;
	kind: ChatCheckKind;
	/** Attachment kinds the text leaves out (the check can't read them), shown with the result. */
	unread?: UnreadAttachment[];
	/**
	 * The provisional title this message gives a new chat. A late "yes" finds
	 * it already written and replaces it, as it holds the message's text.
	 */
	provisionalTitle?: string;
	/**
	 * Called when this check makes the chat private, before anyone is told, so
	 * the caller can put a notice into the chat where it happened. `late`: the
	 * check gave up waiting and the answer came after. Returns whether a notice
	 * is (or will be) in the chat; the client explains it otherwise.
	 */
	onPromoted?: (labels: string[], late: boolean) => boolean;
}

export interface ChatCheckResult {
	/** Labels found, [] for none, null when the check didn't run, failed or timed out. */
	labels: string[] | null;
	/** This check made the chat private (on time). */
	promoted: boolean;
	/** The reason it was made private, when `promoted`. */
	reason?: string;
}

const NOT_RUN: ChatCheckResult = Object.freeze({ labels: null, promoted: false });

// ── circuit breaker ──────────────────────────────────────────────────────────

const breaker = { failures: 0, pausedUntil: 0, lastFailure: '', lastFailureAt: 0 };
/** Latencies of the last checks that got an answer (ms), for the settings page. */
const latencies: number[] = [];

function onAnswered(ms: number): void {
	latencies.push(ms);
	if (latencies.length > 20) latencies.shift();
	if (breaker.failures >= BREAKER_FAILURES) {
		log.warn('Chat privacy checks resumed', { latencyMs: ms });
	}
	breaker.failures = 0;
	breaker.pausedUntil = 0;
}

function onFailed(kind: 'timeout' | 'failed'): void {
	const now = Date.now();
	const sameBurst = now - breaker.lastFailureAt < BREAKER_WINDOW_MS;
	breaker.lastFailureAt = now;
	breaker.lastFailure = kind;
	// A burst counts once; a failed probe after a pause (failures already at the limit) pauses again.
	if (sameBurst && breaker.failures > 0 && breaker.failures < BREAKER_FAILURES) return;
	breaker.failures++;
	if (breaker.failures >= BREAKER_FAILURES) {
		breaker.pausedUntil = Date.now() + BREAKER_PAUSE_MS;
		log.warn('Chat privacy checks paused: the Decisions model kept failing', {
			failures: breaker.failures,
			lastFailure: kind,
			pausedForMs: BREAKER_PAUSE_MS
		});
	}
}

/** Whether checks are paused now. The first check after a pause is the probe. */
function paused(): boolean {
	return breaker.pausedUntil > Date.now();
}

export interface ChatCheckStatus {
	/** Until when checks are paused (ms), or null. */
	pausedUntil: number | null;
	failures: number;
	lastFailure: string | null;
	/** Median latency of the last checks that got an answer, or null. */
	medianLatencyMs: number | null;
}

export function chatCheckStatus(): ChatCheckStatus {
	const sorted = [...latencies].sort((a, b) => a - b);
	return {
		pausedUntil: paused() ? breaker.pausedUntil : null,
		failures: breaker.failures,
		lastFailure: breaker.lastFailure || null,
		medianLatencyMs: sorted.length > 0 ? sorted[Math.floor(sorted.length / 2)] : null
	};
}

/** Test-only: resets the breaker and in-flight state. */
export function resetChatChecks(): void {
	breaker.failures = 0;
	breaker.pausedUntil = 0;
	breaker.lastFailure = '';
	breaker.lastFailureAt = 0;
	latencies.length = 0;
	settled.clear();
	clearInFlightChecks();
}

// ── in-flight checks ─────────────────────────────────────────────────────────

/** Per conversation: resolves when its running check is decided or given up on. */
const settled = new Map<string, Promise<void>>();

/**
 * Resolves once the conversation's running check has an answer or ran out of
 * time, and at once when none is running. "Settled" means decided or given up
 * on, not final: a check that timed out can still make the chat private
 * later, so callers re-read the flag when they act (as `isPrivateContext`
 * does) and never keep it across awaits.
 */
export function settledChatCheck(conversationId: string): Promise<void> {
	return settled.get(conversationId) ?? Promise.resolve();
}

export { inFlightChatChecks } from './in-flight.js';

// ── records ──────────────────────────────────────────────────────────────────

const hashOf = (text: string) => createHash('sha256').update(text).digest('hex');

/** Whether this text of the message was checked already. */
function alreadyChecked(db: Db, messageId: string, hash: string): boolean {
	return (
		db
			.prepare('SELECT 1 FROM message_privacy_checks WHERE message_id = ? AND content_hash = ?')
			.get(messageId, hash) !== undefined
	);
}

/** Records a check; a no-op when the message is gone meanwhile. */
function record(db: Db, messageId: string, hash: string, labels: string[]): void {
	db.prepare(
		`INSERT INTO message_privacy_checks (message_id, content_hash, labels, checked_at)
		 SELECT ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM messages WHERE id = ?)
		 ON CONFLICT (message_id) DO UPDATE SET content_hash = excluded.content_hash,
		   labels = excluded.labels, checked_at = excluded.checked_at`
	).run(messageId, hash, JSON.stringify(labels), Date.now(), messageId);
}

// ── promotion ────────────────────────────────────────────────────────────────

/**
 * Makes the chat private as the check's decision; returns whether it changed.
 * The guard is re-checked at write time: a late answer never overrides a
 * person's decision made meanwhile (made public = dismissed, or private by
 * hand), and a deleted chat is left alone. An empty title, or the provisional
 * one this message gave the chat, becomes a placeholder; any other title came
 * from earlier, public messages and is kept.
 */
export function promoteChat(
	db: Db,
	userId: string,
	conversationId: string,
	labels: string[],
	opts: { provisionalTitle?: string; placeNotice?: () => boolean } = {}
): boolean {
	const reason = privateReasonFor(labels);
	const changed =
		db
			.prepare(
				`UPDATE conversations SET private = 1, private_auto = 1, private_reason = ?,
				   title = CASE WHEN title = '' OR title = ? THEN ? ELSE title END
				 WHERE id = ? AND private = 0 AND private_dismissed_at IS NULL AND deleted_at IS NULL`
			)
			.run(reason, opts.provisionalTitle ?? '', privatePlaceholderTitle(), conversationId)
			.changes === 1;
	if (!changed) return false;
	log.info('Conversation became private', { conversationId, reason });
	let noticed = false;
	try {
		noticed = opts.placeNotice?.() ?? false;
	} catch (e) {
		// The notice is a courtesy; the flag above is what protects the data.
		log.warn('Could not place the privacy notice', {
			conversationId,
			error: e instanceof Error ? e.message : String(e)
		});
	}
	publishServerEvent(userId, {
		type: 'conversation.privacy',
		conversationId,
		private: true,
		reason,
		noticed
	});
	publishServerEvent(userId, { type: 'conversation.updated', conversationId });
	return true;
}

// ── the check ────────────────────────────────────────────────────────────────

/** Tells the chat how its check is going; see `conversation.privacy_check`. */
function announce(
	userId: string,
	conversationId: string,
	input: ChatCheckInput,
	state: PrivacyCheckState,
	extra: { labels?: string[]; promoted?: boolean; noticed?: boolean } = {}
): void {
	publishServerEvent(userId, {
		type: 'conversation.privacy_check',
		conversationId,
		messageId: input.messageId,
		kind: input.kind,
		state,
		...extra,
		...(input.unread && input.unread.length > 0 ? { unread: input.unread } : {})
	});
}

interface ChatRow {
	private: number;
	private_dismissed_at: number | null;
	deleted_at: number | null;
}

/** Why a check doesn't run for this chat, or null when it does. */
function skipReason(db: Db, conversationId: string): string | null {
	if (!isPrivateDataEnabled(db) || !isChatDetectionEnabled(db)) return 'off';
	const row = db
		.prepare('SELECT private, private_dismissed_at, deleted_at FROM conversations WHERE id = ?')
		.get(conversationId) as ChatRow | undefined;
	if (!row || row.deleted_at !== null) return 'gone';
	if (row.private === 1) return 'private';
	if (row.private_dismissed_at !== null) return 'dismissed';
	if (getCodingConversation(db, conversationId)) return 'coding';
	if (!canClassify(db) && !getPresidioUrl(db)) return 'no trusted Decisions model';
	return null;
}

/**
 * Checks a stored message's text in a public chat and makes the chat private
 * when it looks like private data. Resolves with the answer, or with null
 * labels once the time budget runs out; the classification then keeps going,
 * and a late answer is recorded and acted on like an on-time one (without a
 * notice: `noticed` is false). Never throws.
 */
export async function checkChatText(
	db: Db,
	userId: string,
	conversationId: string,
	input: ChatCheckInput
): Promise<ChatCheckResult> {
	if (input.text.replace(/\s/g, '').length < MIN_CHARS) return NOT_RUN;
	if (skipReason(db, conversationId) !== null) return NOT_RUN;
	const hash = hashOf(input.text);
	if (alreadyChecked(db, input.messageId, hash)) return NOT_RUN;
	const isPaused = paused();
	if (isPaused || !canClassify(db)) {
		if (isPaused) {
			log.info('Chat privacy check', { outcome: 'paused', conversationId });
			announce(userId, conversationId, input, 'paused');
		}
		return getPresidioUrl(db)
			? track(conversationId, checkWithPresidioOnly(db, userId, conversationId, input))
			: NOT_RUN;
	}

	const rounds = Math.ceil(
		classificationWindows(input.text.trim()).length / CHAT_PROFILE.concurrency
	);
	const budget = chatCheckTimeoutMs(db) * rounds * (input.kind === 'reply' ? 4 : 1);
	const startedAt = Date.now();
	let late = false;
	/** The final event went out; `finally` sends `failed` when nothing did. */
	let answered = false;

	markCheckRunning(conversationId);
	announce(userId, conversationId, input, 'checking');
	const classify = () =>
		classifySensitive(db, input.text, CHAT_PROFILE, {
			userId,
			source: 'chat',
			conversationId,
			messageId: input.messageId
		}).catch(() => null);
	const work = classify()
		// One more try: a local Decisions model may just be loading or swapped out.
		.then(
			(labels) =>
				labels ??
				new Promise<string[] | null>((resolve) =>
					setTimeout(() => void classify().then(resolve), RETRY_DELAY_MS)
				)
		)
		.then((labels): ChatCheckResult => {
			const ms = Date.now() - startedAt;
			if (labels === null) {
				// A late failure was counted as a timeout already.
				if (!late) onFailed('failed');
				log.info('Chat privacy check', { outcome: 'failed', conversationId, latencyMs: ms });
				answered = true;
				announce(userId, conversationId, input, 'failed');
				return NOT_RUN;
			}
			onAnswered(ms);
			record(db, input.messageId, hash, labels);
			log.info('Chat privacy check', {
				outcome: labels.length > 0 ? 'hit' : 'clean',
				late,
				conversationId,
				latencyMs: ms
			});
			if (labels.length === 0) {
				answered = true;
				announce(userId, conversationId, input, 'clear');
				return { labels, promoted: false };
			}
			let noticed = false;
			const promoted = promoteChat(db, userId, conversationId, labels, {
				provisionalTitle: input.provisionalTitle,
				placeNotice: () => (noticed = input.onPromoted?.(labels, late) ?? false)
			});
			answered = true;
			announce(userId, conversationId, input, 'private', { labels, promoted, noticed });
			return { labels, promoted, reason: promoted ? privateReasonFor(labels) : undefined };
		})
		.catch((e: unknown): ChatCheckResult => {
			log.warn('Chat privacy check failed', {
				conversationId,
				error: e instanceof Error ? e.message : String(e)
			});
			return NOT_RUN;
		})
		.finally(() => {
			markCheckDone(conversationId);
			// Never leaves the chat showing a check that ended without a word.
			if (!answered) announce(userId, conversationId, input, 'failed');
		});

	let timer: ReturnType<typeof setTimeout> | undefined;
	const timeout = new Promise<ChatCheckResult>((resolve) => {
		timer = setTimeout(() => {
			late = true;
			onFailed('timeout');
			announce(userId, conversationId, input, 'late');
			log.info('Chat privacy check timed out', { conversationId, budgetMs: budget });
			resolve(NOT_RUN);
		}, budget);
	});
	return track(
		conversationId,
		Promise.race([work, timeout]).finally(() => clearTimeout(timer))
	);
}

/**
 * The degraded check: Presidio alone, when the Decisions model can't be asked.
 * Only a hit counts (it makes the chat private and tells it so); no hits or a
 * failure leave the chat as it is, unrecorded, and tell it nothing more. The
 * Decisions breaker is left alone: Presidio says nothing about that model.
 * Presidio has its own short timeouts, so this needs no time budget.
 */
async function checkWithPresidioOnly(
	db: Db,
	userId: string,
	conversationId: string,
	input: ChatCheckInput
): Promise<ChatCheckResult> {
	const startedAt = Date.now();
	markCheckRunning(conversationId);
	try {
		const found = await detectWithPresidio(db, input.text.trim()).catch(() => null);
		const asked = new Set(CHAT_PROFILE.questions.map((q) => q.label));
		const labels = (found ?? []).filter((l) => asked.has(l));
		log.info('Chat privacy check', {
			outcome: found === null ? 'failed' : labels.length > 0 ? 'hit' : 'clean',
			degraded: true,
			conversationId,
			latencyMs: Date.now() - startedAt
		});
		if (labels.length === 0) return NOT_RUN;
		let noticed = false;
		const promoted = promoteChat(db, userId, conversationId, labels, {
			provisionalTitle: input.provisionalTitle,
			placeNotice: () => (noticed = input.onPromoted?.(labels, false) ?? false)
		});
		announce(userId, conversationId, input, 'private', { labels, promoted, noticed });
		return { labels, promoted, reason: promoted ? privateReasonFor(labels) : undefined };
	} catch (e) {
		log.warn('Chat privacy check failed', {
			conversationId,
			degraded: true,
			error: e instanceof Error ? e.message : String(e)
		});
		return NOT_RUN;
	} finally {
		markCheckDone(conversationId);
	}
}

/** Registers a running check, so `settledChatCheck` waits for it; returns it. */
function track(conversationId: string, result: Promise<ChatCheckResult>): Promise<ChatCheckResult> {
	// Joined with a check still running for the chat (the previous reply's), so
	// waiting for the newest one never skips an older one.
	const done = Promise.all([settled.get(conversationId), result]).then(() => undefined);
	settled.set(conversationId, done);
	void done.then(() => {
		if (settled.get(conversationId) === done) settled.delete(conversationId);
	});
	return result;
}
