import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

process.env.DATABASE_PATH = ':memory:';
process.env.MEMORY_VOLUME = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-chat-chat-check-'));

/** The fake Decisions model: what it says yes to, and how it answers. */
const decisions = vi.hoisted(() => ({
	yes: [] as string[],
	calls: [] as { input: string; questions: string[] }[],
	failing: false,
	/** Holds every answer until released (a slow model). */
	gate: null as Promise<void> | null,
	inFlight: 0,
	maxInFlight: 0
}));
vi.mock('../decisions/handler.js', async (importOriginal) => {
	const original = await importOriginal<typeof import('../decisions/handler.js')>();
	return {
		...original,
		forwardDecisions: vi.fn(async (request: { input: string; questions: { name: string }[] }) => {
			decisions.calls.push({
				input: request.input,
				questions: request.questions.map((q) => q.name)
			});
			decisions.inFlight++;
			decisions.maxInFlight = Math.max(decisions.maxInFlight, decisions.inFlight);
			try {
				await decisions.gate;
				if (decisions.failing) throw new Error('model down');
				return new Response(
					JSON.stringify({
						answers: request.questions.map((q) => ({
							name: q.name,
							probability: decisions.yes.includes(q.name) ? 0.9 : 0.1
						}))
					})
				);
			} finally {
				decisions.inFlight--;
			}
		})
	};
});

const { closeDb, getDb } = await import('../db/index.js');
const {
	createConversation,
	setConversationPrivate,
	softDeleteConversation,
	listConversationsSince
} = await import('../db/repo/conversations.js');
const { createMessage } = await import('../db/repo/messages.js');
const { subscribeAllServerEvents } = await import('../events/bus.js');
const { seedPrivacyFixture, setRole } = await import('./fixtures.js');
const { setChatDetectionEnabled, setPrivateDataEnabled } = await import('./feature.js');
const { CHAT_PROFILE } = await import('./classify.js');
const {
	BREAKER_FAILURES,
	BREAKER_PAUSE_MS,
	BREAKER_WINDOW_MS,
	chatCheckStatus,
	checkChatText,
	inFlightChatChecks,
	resetChatChecks,
	settledChatCheck
} = await import('./chat-check.js');

let fx: ReturnType<typeof seedPrivacyFixture>;
let events: { type: string; noticed?: boolean; reason?: string }[] = [];
let unsubscribe: () => void = () => undefined;

beforeEach(() => {
	closeDb();
	const db = getDb();
	fx = seedPrivacyFixture(db);
	setRole(db, 'decisions', fx.trusted);
	setPrivateDataEnabled(db, true);
	Object.assign(decisions, { yes: [], calls: [], failing: false, gate: null });
	decisions.inFlight = 0;
	decisions.maxInFlight = 0;
	resetChatChecks();
	events = [];
	unsubscribe = subscribeAllServerEvents((_user, event) => {
		events.push(event as never);
	});
});

afterEach(() => {
	unsubscribe();
	vi.useRealTimers();
});

const HEALTH_TEXT = 'I was diagnosed with type 2 diabetes last week';

function publicChat(title = '') {
	const db = getDb();
	const c = createConversation(db, fx.userId, { title, ...fx.untrusted, private: false });
	const m = createMessage(db, {
		conversationId: c.id,
		role: 'user',
		parts: [{ type: 'text', text: HEALTH_TEXT }]
	});
	return { id: c.id, messageId: m.id };
}

function chatRow(id: string) {
	return getDb()
		.prepare(
			'SELECT title, private, private_auto, private_reason, private_dismissed_at FROM conversations WHERE id = ?'
		)
		.get(id) as {
		title: string;
		private: number;
		private_auto: number;
		private_reason: string | null;
		private_dismissed_at: number | null;
	};
}

const check = (
	chat: { id: string; messageId: string },
	text = HEALTH_TEXT,
	extra: {
		provisionalTitle?: string;
		kind?: 'message' | 'reply';
		onPromoted?: (labels: string[], late: boolean) => boolean;
	} = {}
) =>
	checkChatText(getDb(), fx.userId, chat.id, {
		messageId: chat.messageId,
		text,
		kind: extra.kind ?? 'message',
		provisionalTitle: extra.provisionalTitle,
		onPromoted: extra.onPromoted
	});

/** Lets a gated model answer. */
function slowModel(): () => void {
	let release!: () => void;
	decisions.gate = new Promise<void>((resolve) => (release = resolve));
	return release;
}

describe('chat privacy check: when it runs', () => {
	it('asks the chat questions only, with the stricter threshold', async () => {
		const chat = publicChat();
		await check(chat);
		expect(decisions.calls).toHaveLength(1);
		expect(decisions.calls[0].questions).toEqual(CHAT_PROFILE.questions.map((q) => q.name));
		expect(decisions.calls[0].questions).not.toContain('people');
	});

	it.each([
		[
			'the chat is private',
			() => undefined,
			(id: string) => setConversationPrivate(getDb(), id, true)
		],
		['private data is off', () => setPrivateDataEnabled(getDb(), false), () => undefined],
		['detection is off', () => setChatDetectionEnabled(getDb(), false), () => undefined],
		[
			'no Decisions model is trusted',
			() => setRole(getDb(), 'decisions', fx.untrusted),
			() => undefined
		],
		[
			'it is a coding chat',
			() => undefined,
			(id: string) =>
				getDb()
					.prepare(
						`INSERT INTO coding_conversations (conversation_id, project_id, project_title, provider_instance_id, model, runtime_mode, created_at, updated_at)
						 VALUES (?, 'p', 'P', 'codex', 'm', 'full-access', 0, 0)`
					)
					.run(id)
		],
		[
			'the user dismissed it',
			() => undefined,
			(id: string) =>
				getDb().prepare('UPDATE conversations SET private_dismissed_at = 1 WHERE id = ?').run(id)
		]
	])('skips the model when %s', async (_label, setup, setupChat) => {
		setup();
		const chat = publicChat();
		setupChat(chat.id);
		decisions.yes = ['health'];
		const result = await check(chat);
		expect(result).toEqual({ labels: null, promoted: false });
		expect(decisions.calls).toEqual([]);
	});

	it('skips texts too short to hold anything', async () => {
		const chat = publicChat();
		expect((await check(chat, ' ok ')).labels).toBeNull();
		expect(decisions.calls).toEqual([]);
	});

	it('checks a text once, and again when a re-send changes it', async () => {
		const chat = publicChat();
		expect((await check(chat)).labels).toEqual([]);
		expect((await check(chat)).labels).toBeNull();
		expect(decisions.calls).toHaveLength(1);
		await check(chat, `${HEALTH_TEXT} and more`);
		expect(decisions.calls).toHaveLength(2);
	});

	it('records no failed check, so the next try asks again', async () => {
		const chat = publicChat();
		decisions.failing = true;
		expect((await check(chat)).labels).toBeNull();
		// Tried twice: a local model may just have been loading.
		expect(decisions.calls).toHaveLength(2);
		decisions.failing = false;
		expect((await check(chat)).labels).toEqual([]);
		expect(decisions.calls).toHaveLength(3);
	});

	it('tries a failed call once more before giving up', async () => {
		const chat = publicChat();
		decisions.yes = ['health'];
		decisions.failing = true;
		const pending = check(chat);
		await vi.waitFor(() => expect(decisions.calls).toHaveLength(1));
		decisions.failing = false;
		expect(await pending).toMatchObject({ labels: ['health'], promoted: true });
		expect(chatCheckStatus().failures).toBe(0);
	});

	it('runs a long text 4 windows at a time', async () => {
		const chat = publicChat();
		await check(chat, 'word '.repeat(10_000));
		expect(decisions.calls.length).toBeGreaterThan(4);
		expect(decisions.maxInFlight).toBe(CHAT_PROFILE.concurrency);
	});
});

describe('chat privacy check: what a hit does', () => {
	it('makes a new chat private with a reason and a placeholder title', async () => {
		const chat = publicChat();
		decisions.yes = ['health'];
		let placedWhileUnannounced: boolean | null = null;
		const onPromoted = vi.fn(() => {
			// The notice goes into the chat before anyone is told about it.
			placedWhileUnannounced = !events.some((e) => e.type === 'conversation.privacy');
			return true;
		});
		const result = await check(chat, HEALTH_TEXT, { onPromoted });
		expect(result).toMatchObject({ labels: ['health'], promoted: true });
		expect(onPromoted).toHaveBeenCalledWith(['health'], false);
		expect(placedWhileUnannounced).toBe(true);
		const row = chatRow(chat.id);
		expect(row).toMatchObject({ private: 1, private_auto: 1 });
		expect(row.private_reason).toBe('Marked private automatically: looks like health');
		expect(row.title).toMatch(/^Private chat/);
		expect(events.find((e) => e.type === 'conversation.privacy')).toMatchObject({
			reason: row.private_reason,
			noticed: true
		});
	});

	it('replaces the provisional title from this message, keeps an earlier one', async () => {
		decisions.yes = ['health'];
		const fresh = publicChat('I was diagnosed with type 2 diabetes last week');
		await check(fresh, HEALTH_TEXT, {
			provisionalTitle: 'I was diagnosed with type 2 diabetes last week'
		});
		expect(chatRow(fresh.id).title).toMatch(/^Private chat/);
		const older = publicChat('Trip planning');
		await check(older, HEALTH_TEXT, { provisionalTitle: 'I was diagnosed…' });
		expect(chatRow(older.id).title).toBe('Trip planning');
	});

	it('says nothing when the text looks harmless', async () => {
		const chat = publicChat();
		expect(await check(chat)).toEqual({ labels: [], promoted: false });
		expect(chatRow(chat.id).private).toBe(0);
		expect(events.filter((e) => e.type === 'conversation.privacy')).toEqual([]);
	});

	it('says no notice is in the chat when none could be placed, so the client explains it', async () => {
		const chat = publicChat();
		decisions.yes = ['secrets'];
		await check(chat, 'Your password is hunter2', { kind: 'reply', onPromoted: () => false });
		expect(events.find((e) => e.type === 'conversation.privacy')?.noticed).toBe(false);
	});
});

describe('chat privacy check: time and failures', () => {
	it('gives up at its time limit, then acts on the late answer', async () => {
		vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
		const chat = publicChat();
		decisions.yes = ['health'];
		const release = slowModel();
		const onPromoted = vi.fn(() => false);
		const pending = check(chat, HEALTH_TEXT, { onPromoted });
		expect(inFlightChatChecks()).toEqual([chat.id]);
		let settled = false;
		void settledChatCheck(chat.id).then(() => (settled = true));
		await vi.advanceTimersByTimeAsync(8000);
		expect(await pending).toEqual({ labels: null, promoted: false });
		expect(settled).toBe(true);
		expect(chatRow(chat.id).private).toBe(0);

		release();
		await vi.waitFor(() => expect(chatRow(chat.id).private).toBe(1));
		expect(inFlightChatChecks()).toEqual([]);
		// Recorded: a regenerate doesn't ask again.
		await check(chat);
		expect(decisions.calls).toHaveLength(1);
		// The caller learns the answer came late (and could place no notice here).
		expect(onPromoted).toHaveBeenCalledWith(['health'], true);
		expect(events.find((e) => e.type === 'conversation.privacy')?.noticed).toBe(false);
		// And it counted as an answer: the breaker is closed again.
		expect(chatCheckStatus().failures).toBe(0);
	});

	it("a late answer doesn't override a decision made meanwhile", async () => {
		vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
		const db = getDb();
		decisions.yes = ['health'];
		const dismissed = publicChat();
		const deleted = publicChat();
		const release = slowModel();
		const a = check(dismissed);
		const b = check(deleted);
		await vi.advanceTimersByTimeAsync(8000);
		await Promise.all([a, b]);
		db.prepare('UPDATE conversations SET private_dismissed_at = 1 WHERE id = ?').run(dismissed.id);
		softDeleteConversation(db, fx.userId, deleted.id);
		release();
		await vi.waitFor(() => expect(inFlightChatChecks()).toEqual([]));
		expect(chatRow(dismissed.id).private).toBe(0);
		expect(chatRow(deleted.id).private).toBe(0);
		expect(events.filter((e) => e.type === 'conversation.privacy')).toEqual([]);
	});

	it('counts a burst of failures at once as one', async () => {
		decisions.failing = true;
		await Promise.all(Array.from({ length: BREAKER_FAILURES + 2 }, () => check(publicChat())));
		expect(chatCheckStatus()).toMatchObject({ pausedUntil: null, failures: 1 });
	});

	it('pauses after repeated failures, then probes once the pause is over', async () => {
		decisions.failing = true;
		let now = Date.now();
		const clock = vi.spyOn(Date, 'now').mockImplementation(() => now);
		for (let i = 0; i < BREAKER_FAILURES; i++) {
			// Apart in time, so each is its own failure, not one burst.
			now += BREAKER_WINDOW_MS + 1;
			await check(publicChat());
		}
		expect(chatCheckStatus().pausedUntil).not.toBeNull();
		const calls = decisions.calls.length;
		await check(publicChat());
		expect(decisions.calls).toHaveLength(calls);

		now += BREAKER_PAUSE_MS + 1;
		clock.mockImplementation(() => now);
		decisions.failing = false;
		expect((await check(publicChat())).labels).toEqual([]);
		expect(chatCheckStatus()).toMatchObject({ pausedUntil: null, failures: 0 });
		vi.restoreAllMocks();
	});

	it('settles at once when nothing is running', async () => {
		await expect(settledChatCheck('nothing')).resolves.toBeUndefined();
	});
});

describe('chat privacy: dismissal and search', () => {
	it('making a marked chat public dismisses the check; making it private by hand clears that', async () => {
		const db = getDb();
		decisions.yes = ['health'];
		const chat = publicChat();
		await check(chat);
		expect(setConversationPrivate(db, chat.id, false)).toBe(true);
		const dismissed = chatRow(chat.id);
		expect(dismissed).toMatchObject({ private: 0, private_auto: 0, private_reason: null });
		expect(dismissed.private_dismissed_at).not.toBeNull();
		// The check leaves it alone now.
		const again = publicChat();
		db.prepare('UPDATE messages SET conversation_id = ? WHERE id = ?').run(
			chat.id,
			again.messageId
		);
		expect(
			(await check({ id: chat.id, messageId: again.messageId }, `${HEALTH_TEXT}!`)).labels
		).toBeNull();

		setConversationPrivate(db, chat.id, true);
		expect(chatRow(chat.id).private_dismissed_at).toBeNull();
	});

	it('making a chat public that a person made private dismisses nothing', () => {
		const db = getDb();
		const chat = publicChat();
		setConversationPrivate(db, chat.id, true);
		setConversationPrivate(db, chat.id, false);
		expect(chatRow(chat.id).private_dismissed_at).toBeNull();
	});

	it('public listings leave out a chat whose check is still running', async () => {
		vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
		const db = getDb();
		const chat = publicChat();
		const listed = () =>
			listConversationsSince(db, fx.userId, 0, { includePrivate: false }).map((c) => c.id);
		expect(listed()).toContain(chat.id);
		const release = slowModel();
		const pending = check(chat);
		expect(listed()).not.toContain(chat.id);
		release();
		await pending;
		expect(listed()).toContain(chat.id);
	});
});

describe('chat privacy check: what the chat is told', () => {
	type CheckEvent = { type: string; state?: string; kind?: string; messageId?: string } & Record<
		string,
		unknown
	>;
	const checkEvents = () =>
		(events as CheckEvent[]).filter((e) => e.type === 'conversation.privacy_check');
	const states = () => checkEvents().map((e) => e.state);

	it('says it is checking, then that nothing was found', async () => {
		const chat = publicChat();
		await checkChatText(getDb(), fx.userId, chat.id, {
			messageId: chat.messageId,
			text: HEALTH_TEXT,
			kind: 'message',
			unread: ['images']
		});
		expect(states()).toEqual(['checking', 'clear']);
		expect(checkEvents()[1]).toMatchObject({
			conversationId: chat.id,
			messageId: chat.messageId,
			kind: 'message',
			unread: ['images']
		});
	});

	it('tells the result once the chat is private, with whether a notice is in it', async () => {
		const chat = publicChat();
		decisions.yes = ['health'];
		await check(chat, HEALTH_TEXT, { kind: 'reply', onPromoted: () => true });
		expect(events.map((e) => e.type).filter((t) => t.startsWith('conversation.'))).toEqual([
			'conversation.privacy_check',
			'conversation.privacy',
			'conversation.updated',
			'conversation.privacy_check'
		]);
		expect(checkEvents()[1]).toMatchObject({
			kind: 'reply',
			state: 'private',
			labels: ['health'],
			promoted: true,
			noticed: true
		});
	});

	it('tells nothing for a chat a person made public', async () => {
		const chat = publicChat();
		getDb().prepare('UPDATE conversations SET private_dismissed_at = 1 WHERE id = ?').run(chat.id);
		decisions.yes = ['health'];
		// A dismissed chat isn't checked at all: nothing to tell.
		await check(chat);
		expect(states()).toEqual([]);
	});

	it('says when it runs late, then the late answer', async () => {
		vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
		const chat = publicChat();
		const release = slowModel();
		const pending = check(chat);
		await vi.advanceTimersByTimeAsync(8000);
		await pending;
		expect(states()).toEqual(['checking', 'late']);
		release();
		await vi.waitFor(() => expect(states()).toEqual(['checking', 'late', 'clear']));
	});

	it('says when it failed, and when checks are paused', async () => {
		decisions.failing = true;
		let now = Date.now();
		const clock = vi.spyOn(Date, 'now').mockImplementation(() => now);
		for (let i = 0; i < BREAKER_FAILURES; i++) {
			now += BREAKER_WINDOW_MS + 1;
			await check(publicChat());
		}
		expect(states()).toEqual(Array(BREAKER_FAILURES).fill(['checking', 'failed']).flat());
		events = [];
		await check(publicChat());
		expect(states()).toEqual(['paused']);
		clock.mockRestore();
	});

	it('tells nothing for what it does not check', async () => {
		const chat = publicChat();
		await check(chat, 'ok');
		await check(chat);
		events = [];
		// Checked already (a regenerate): the earlier answer stands.
		await check(chat);
		expect(states()).toEqual([]);
	});
});
