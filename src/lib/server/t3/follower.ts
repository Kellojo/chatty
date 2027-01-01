// Follows one coding task's T3 Code thread and mirrors it into Chatty:
// - live: the active run streams into the chat stream registry as UI message
//   chunks, so the normal chat UI (resume, Stop, sidebar spinner) just works;
// - persisted: every run's reply is written as an assistant message;
// - task state (status, branch, PR, pending approval/question) goes to
//   `coding_conversations` and is announced with `coding.task.updated`.
//
// One follower per conversation, kept alive while the task is active and for a
// grace period after it goes idle. It reconnects with backoff if the socket drops,
// and gives up after MAX_FAILED_ATTEMPTS attempts in a row that never got the
// thread (unreachable server, or one that never sends a snapshot) — more while
// a Chatty turn is live; thread sync and the next turn re-create it on demand.

import { randomUUID } from 'node:crypto';
import type { UIMessageChunk } from 'ai';
import {
	appendChunk,
	getStreamStartedAt,
	hasActiveStream,
	markDone,
	registerStream,
	releaseStream
} from '../chat/streams.js';
import { decryptSecret } from '../crypto.js';
import { getDb, type Db } from '../db/index.js';
import { getRunningAgentRunByConversation } from '../db/repo/agent-runs.js';
import {
	getCodingConversation,
	getCodingRequestAnswers,
	updateCodingConversation
} from '../db/repo/coding-conversations.js';
import {
	markEnvironmentUnauthorized,
	type CodingEnvironmentRow
} from '../db/repo/coding-environments.js';
import { getConversation, touchConversation } from '../db/repo/conversations.js';
import {
	compareMessageParts,
	createMessage,
	getMessage,
	getMessageMeta,
	listActivePathIds,
	messageConversationId,
	orderActivePath,
	partialSaveIntervalMs,
	reopenMessage,
	updateMessage,
	updateMessageParts,
	type MessageMeta
} from '../db/repo/messages.js';
import { publishServerEvent } from '../events/bus.js';
import { createLogger } from '../logger.js';
import { t3HttpGet, T3ClientError, type T3Connection, type T3Stream } from './client.js';
import { parseDiffStat } from './diff.js';
import { projectRender, wantsProjection } from './board-projection.js';
import type { StoredPart } from './html-render.js';
import { readHtmlRender } from '$lib/html-render.js';
import {
	activeRun,
	applyStreamItem,
	changedRuns,
	copyThreadRecords,
	emptyThreadState,
	fetchedOutput,
	hasRunningSubagent,
	hasUnloadedOutput,
	isAgentNotification,
	isRunActive,
	isRunFinished,
	itemsOfType,
	runItems,
	runItemsEvicted,
	MAX_THREAD_RECORDS,
	messageText,
	renderRunSegments,
	replyMessageId,
	runFailureText,
	runForUserMessage,
	sortedRuns,
	storedOutputs,
	streamItemRun,
	summarizeTask,
	threadMessageOrder,
	type RenderedEntry,
	type RunSegment,
	type ThreadState
} from './projection.js';
import {
	acquireT3Connection,
	closeAllT3Connections,
	closeT3Connections,
	type T3Lease
} from './pool.js';
import { queueThreadStatePush, reconcileThreadState, remoteThreadState } from './thread-state.js';

const log = createLogger('t3-follower');

const RENDER_DEBOUNCE_MS = 120;
/**
 * Least time between saves of a reply that is still streaming; larger replies
 * wait longer (see partialSaveIntervalMs). Live clients follow the stream, and
 * the run itself stays on T3, so the saved copy only serves reloads.
 */
const PERSIST_INTERVAL_MS = 1000;
const IDLE_STOP_MS = 5 * 60 * 1000;
const MIN_RECONNECT_MS = 2000;
const MAX_RECONNECT_MS = 60_000;
/** Consecutive attempts without a snapshot before the follower gives up (~4 min of backoff). */
export const MAX_FAILED_ATTEMPTS = 8;
/** The same, while a Chatty turn is live (~15 min): a reply can't spin forever. */
export const MAX_FAILED_ATTEMPTS_LIVE = 20;
/** How long a turn may wait for its remote run to show up before it ends with an error. */
export const UNBOUND_TURN_TIMEOUT_MS = 10 * 60 * 1000;
export const UNBOUND_TURN_ERROR = 'The coding agent did not start working on this message.';
export const RUN_GONE_ERROR = 'The coding task’s run is no longer available.';
/** Spacing and number of retries for omitted command output that failed to load. */
const OUTPUT_RETRY_MS = 30_000;
const MAX_OUTPUT_ATTEMPTS = 3;
/** Omitted outputs fetched at once; the rest wait their turn. */
const MAX_OUTPUT_FETCHES = 4;
/** How long a subscription may stay silent before the attempt counts as failed. */
export const SNAPSHOT_TIMEOUT_MS = 30_000;
export const GAVE_UP_ERROR =
	'Lost connection to the coding environment. Send a message to reconnect.';
/** Only fetch omitted command output for the most recent runs. */
const OUTPUT_FETCH_RUNS = 3;
/** Wait for edits to settle before re-reading the change size. */
const DIFF_DEBOUNCE_MS = 2000;

type Rec = Record<string, unknown>;

/** The fields of a reply's row that saving it compares against. */
interface StoredReply {
	/** Null when not known to equal anything rendered here (compared in SQL, see persistSegment). */
	parts: string | null;
	status: string;
	error: string | null;
}

interface EmittedPart {
	started: boolean;
	sent: string;
	ended: boolean;
}

interface LiveTurn {
	controller: AbortController;
	messageId: string;
	userMessageId: string | null;
	runId: string | null;
	interruptWhenBound: boolean;
	emitted: Map<string, EmittedPart>;
	/** Ends the turn if it never binds to a run; see {@link UNBOUND_TURN_TIMEOUT_MS}. */
	bindTimer: ReturnType<typeof setTimeout> | null;
}

const isUnauthorized = (e: unknown): e is T3ClientError =>
	e instanceof T3ClientError && e.kind === 'unauthorized';

const notFollowedError = () =>
	new T3ClientError('This coding task is no longer connected', 'protocol');

let shuttingDown = false;
// Kept on globalThis: a dev-server hot reload of this module (or anything it
// imports) would otherwise forget the running followers, and a second one
// would start for the same thread while the first keeps streaming unseen.
const globalFollowers = globalThis as { __codingFollowers?: Map<string, CodingFollower> };
const followers = (globalFollowers.__codingFollowers ??= new Map<string, CodingFollower>());

export class CodingFollower {
	private state: ThreadState = emptyThreadState();
	/** Share of the environment's socket (see ./pool.ts); taken on first use. */
	private lease: T3Lease | null = null;
	/** The socket whose close this follower listens for. */
	private watchedConn: T3Connection | null = null;
	private unwatchConn: (() => void) | null = null;
	private stream: T3Stream | null = null;
	/**
	 * A resumed subscription (`afterSequence`) that never answered: subscribe
	 * for a full snapshot from then on.
	 */
	private resumeUnsupported = false;
	private stopped = false;
	private reconnectDelay = MIN_RECONNECT_MS;
	private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
	private snapshotTimer: ReturnType<typeof setTimeout> | null = null;
	/** Subscription attempts in a row that ended without a snapshot. */
	private failedAttempts = 0;
	/** Whether the current (or last) subscription attempt received a snapshot. */
	private attemptGotSnapshot = false;
	private renderTimer: ReturnType<typeof setTimeout> | null = null;
	private idleTimer: ReturnType<typeof setTimeout> | null = null;
	private live: LiveTurn | null = null;
	private readonly persisted = new Map<
		string,
		{
			json: string;
			at: number;
			status: string;
			/** The reply's entries and their states (see entryShape) when last saved. */
			shape: string;
			/** How many finished html_render pages it held when last saved. */
			pages: number;
			/**
			 * What the reply's row holds, as last written or read here: the
			 * follower is the only writer of its replies, so saves compare against
			 * this instead of reading the whole (possibly huge) row back each time.
			 * Null when unknown.
			 */
			row: StoredReply | null;
		}
	>();
	private readonly commandOutputs = new Map<string, string>();
	/** html_render calls already offered to the canvas (see projectRenders). */
	private readonly projectedRenders = new Set<string>();
	/**
	 * Replies whose stored outputs were looked at (see seedStoredOutputs): once
	 * per reply and follower, on its first render here.
	 */
	private readonly outputsChecked = new Set<string>();
	/** Omitted outputs queued or being fetched. */
	private readonly fetchingOutputs = new Set<string>();
	private readonly outputQueue: { id: string; runId: string }[] = [];
	private activeOutputFetches = 0;
	/** Per run: its output fetches queued or in flight, and whether one brought output. */
	private readonly runOutputFetches = new Map<string, { pending: number; loaded: boolean }>();
	/** Runs with a throttled save still to write, and the timer that renders them then. */
	private readonly flushRuns = new Set<string>();
	private flushTimer: ReturnType<typeof setTimeout> | null = null;
	private flushAt = 0;
	/** Omitted outputs whose fetch failed: when last tried, and how often. */
	private readonly failedOutputs = new Map<string, { at: number; attempts: number }>();
	/**
	 * Runs whose parts may have changed since they were last rendered. Rendering
	 * is synchronous and grows with the run's size, so re-rendering a long
	 * thread's whole history on every streamed delta stalls the event loop.
	 */
	private readonly dirtyRuns = new Set<string>();
	private allRunsDirty = true;
	/**
	 * Messages were added since they were last put in the thread's order (see
	 * orderMessages). Starts true: an earlier follower may have left them out of order.
	 */
	private orderDirty = true;
	private lastSummaryJson = '';
	private lastStatus: string | null = null;
	private lastRemoteStateJson: string | null = null;
	private diffKey: string | null = null;
	private diffTimer: ReturnType<typeof setTimeout> | null = null;
	private diffInFlight = false;
	/** A refresh was asked for while one was in flight: run once more after it. */
	private diffRerun = false;
	private diffWarned = false;
	/** Project checkout path, for tasks without a worktree; undefined = not looked up yet. */
	private projectRoot: string | null | undefined = undefined;
	private hasSnapshot = false;
	/** Imported thread: its first render is past history and must not bump the chat. */
	private quietHistory: boolean;

	constructor(
		readonly conversationId: string,
		readonly userId: string,
		private env: CodingEnvironmentRow,
		private threadId: string | null,
		private readonly db: Db = getDb(),
		opts: { quietHistory?: boolean } = {}
	) {
		this.quietHistory = opts.quietHistory === true;
		const row = getCodingConversation(db, conversationId);
		this.lastStatus = row?.status ?? null;
	}

	// ── connection ──────────────────────────────────────────────────────

	/**
	 * The environment's shared socket (opened if needed). Commands and the
	 * subscription use it, as do the environment's other followers.
	 */
	private async connection(): Promise<T3Connection> {
		// A stopped follower must not reopen a socket with credentials that may
		// have just been removed or replaced.
		if (this.stopped) throw notFollowedError();
		this.lease ??= acquireT3Connection(this.env);
		const conn = await this.lease.connection();
		if (this.stopped) throw notFollowedError();
		if (this.watchedConn !== conn) {
			this.unwatchConn?.();
			this.watchedConn = conn;
			this.unwatchConn = conn.onClose(() => {
				if (this.watchedConn !== conn) return;
				this.watchedConn = null;
				this.unwatchConn = null;
				this.stream = null;
				this.scheduleReconnect();
			});
		}
		return conn;
	}

	/** The thread arrived (snapshot), or a resumed subscription answered. */
	private onThreadConfirmed(): void {
		this.hasSnapshot = true;
		this.attemptGotSnapshot = true;
		this.failedAttempts = 0;
		this.reconnectDelay = MIN_RECONNECT_MS;
		this.clearSnapshotTimer();
	}

	/** Starts following the thread (idempotent). */
	async follow(): Promise<void> {
		if (this.stopped || !this.threadId) return;
		this.cancelIdleStop();
		if (this.stream) {
			// Already following: a render re-arms the idle stop from now, if due.
			if (this.hasSnapshot) this.scheduleRender();
			return;
		}
		await this.subscribe();
	}

	/**
	 * Opens the thread subscription. Reconnects come through here rather than
	 * {@link follow}, so they don't hold off the idle stop.
	 */
	private async subscribe(): Promise<void> {
		if (this.stopped || !this.threadId || this.stream) return;
		this.attemptGotSnapshot = false;
		try {
			const conn = await this.connection();
			if (this.stream || this.stopped) return;
			// Reconnecting with the thread already in memory: ask only for what
			// happened since. T3 replays the events after `afterSequence` (or sends
			// a snapshot when it can't), then a `synchronized` marker.
			const resumeFrom =
				this.hasSnapshot && !this.resumeUnsupported ? this.state.lastSequence : null;
			const resumed = resumeFrom !== null;
			const stream = conn.stream(
				'orchestration.subscribeThread',
				resumed
					? { threadId: this.threadId, afterSequence: resumeFrom, requestCompletionMarker: true }
					: { threadId: this.threadId },
				{
					onValue: (value) => {
						const kind = (value as Rec | null)?.kind;
						// Anything arriving on a resumed subscription shows it works.
						if (resumed && !this.attemptGotSnapshot) this.onThreadConfirmed();
						if (kind === 'synchronized') {
							if (this.hasSnapshot) this.scheduleRender();
							return;
						}
						// A snapshot replaces everything: only runs whose records differ
						// from the ones already rendered need rendering again.
						const before =
							kind === 'snapshot' && this.hasSnapshot ? copyThreadRecords(this.state) : null;
						if (applyStreamItem(this.state, value)) {
							this.markDirty(
								before ? changedRuns(before, this.state) : streamItemRun(value, this.state)
							);
							if (kind === 'snapshot') this.onThreadConfirmed();
							this.scheduleRender();
						}
					},
					onEnd: (error) => {
						if (this.stopped) return;
						if (this.stream === stream) this.stream = null;
						this.clearSnapshotTimer();
						if (error) this.recordError(error);
						// A rejected token won't start working on its own: don't retry.
						if (isUnauthorized(error)) this.stopUnauthorized(error);
						else this.scheduleReconnect();
					}
				}
			);
			this.stream = stream;
			// A server that accepts the subscription but never sends the thread
			// would otherwise keep this follower (and its socket) forever.
			this.clearSnapshotTimer();
			this.snapshotTimer = setTimeout(() => {
				this.snapshotTimer = null;
				if (this.attemptGotSnapshot || this.stream !== stream) return;
				stream.cancel();
				this.stream = null;
				if (resumed) this.resumeUnsupported = true;
				this.recordError(
					new T3ClientError('The coding environment did not send the task', 'remote')
				);
				this.scheduleReconnect();
			}, SNAPSHOT_TIMEOUT_MS);
			this.snapshotTimer.unref?.();
		} catch (e) {
			// Stopped while connecting: deliberate, not a connection problem.
			if (this.stopped) return;
			this.recordError(e);
			if (isUnauthorized(e)) this.stopUnauthorized(e);
			else this.scheduleReconnect();
		}
	}

	/** Stops for good on a rejected token, marking the environment as such. */
	private stopUnauthorized(e: T3ClientError): void {
		markEnvironmentUnauthorized(this.db, this.env, e.message);
		this.stop(e.message);
	}

	private clearSnapshotTimer(): void {
		if (this.snapshotTimer) clearTimeout(this.snapshotTimer);
		this.snapshotTimer = null;
	}

	private scheduleReconnect(): void {
		if (this.stopped || this.reconnectTimer || !this.threadId) return;
		if (!this.attemptGotSnapshot) this.failedAttempts++;
		const limit = this.live ? MAX_FAILED_ATTEMPTS_LIVE : MAX_FAILED_ATTEMPTS;
		if (this.failedAttempts >= limit) {
			this.giveUp();
			return;
		}
		const delay = this.reconnectDelay;
		this.reconnectDelay = Math.min(this.reconnectDelay * 2, MAX_RECONNECT_MS);
		this.reconnectTimer = setTimeout(() => {
			this.reconnectTimer = null;
			void this.subscribe();
		}, delay);
		this.reconnectTimer.unref?.();
	}

	/** Stops after repeated failed attempts; see the header comment. */
	private giveUp(): void {
		log.warn('Giving up on a coding task after repeated connection failures', {
			conversationId: this.conversationId,
			attempts: this.failedAttempts
		});
		this.recordError(new T3ClientError(GAVE_UP_ERROR, 'unreachable'));
		this.stop(GAVE_UP_ERROR);
	}

	private recordError(e: unknown): void {
		const message =
			e instanceof T3ClientError ? e.message : 'Lost connection to the coding environment';
		log.warn('Coding task connection problem', {
			conversationId: this.conversationId,
			error: e instanceof Error ? e.message : String(e)
		});
		const row = getCodingConversation(this.db, this.conversationId);
		if (row && row.last_error !== message) {
			updateCodingConversation(this.db, this.conversationId, { lastError: message });
			publishServerEvent(this.userId, {
				type: 'coding.task.updated',
				conversationId: this.conversationId
			});
		}
	}

	/**
	 * Stops following. A reply still streaming is ended locally (with `reason`
	 * as its error, if given); the remote run is left alone and keeps going on
	 * T3, where the next follower for the task picks it up again.
	 */
	stop(reason?: string): void {
		if (this.stopped) return;
		this.stopped = true;
		this.pendingInterruptFor = null;
		this.endLive({
			interrupted: true,
			errorText: reason,
			settleError: reason ?? 'Response interrupted'
		});
		this.cancelIdleStop();
		if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
		this.clearSnapshotTimer();
		if (this.renderTimer) clearTimeout(this.renderTimer);
		if (this.flushTimer) clearTimeout(this.flushTimer);
		if (this.diffTimer) clearTimeout(this.diffTimer);
		this.stream?.cancel();
		this.stream = null;
		this.unwatchConn?.();
		this.unwatchConn = null;
		this.watchedConn = null;
		this.lease?.release();
		this.lease = null;
		if (followers.get(this.conversationId) === this) followers.delete(this.conversationId);
	}

	get environmentId(): string {
		return this.env.id;
	}

	updateEnvironment(env: CodingEnvironmentRow): void {
		const moved = env.base_url !== this.env.base_url || env.token_enc !== this.env.token_enc;
		this.env = env;
		// The next call takes a share of the socket with the current credentials.
		if (moved) {
			this.lease?.release();
			this.lease = null;
		}
	}

	// ── commands ────────────────────────────────────────────────────────

	private async rpc(tag: string, payload: unknown): Promise<unknown> {
		const conn = await this.connection();
		return conn.call(tag, payload);
	}

	async launch(input: {
		threadId: string;
		projectId: string;
		title: string;
		modelSelection: { instanceId: string; model: string; options?: unknown[] };
		runtimeMode: string;
		workspaceStrategy: Rec;
		message: { id: string; text: string; attachments?: readonly unknown[] };
	}): Promise<void> {
		this.threadId = input.threadId;
		await this.rpc('orchestration.launchThread', {
			commandId: randomUUID(),
			threadId: input.threadId,
			projectId: input.projectId,
			title: input.title,
			generateTitle: true,
			creationSource: 'web',
			modelSelection: input.modelSelection,
			runtimeMode: input.runtimeMode,
			interactionMode: 'default',
			workspaceStrategy: input.workspaceStrategy,
			initialMessage: {
				messageId: input.message.id,
				text: input.message.text,
				attachments: input.message.attachments ?? []
			}
		});
	}

	async sendMessage(message: {
		id: string;
		text: string;
		/** References from ./attachments.ts. */
		attachments?: readonly unknown[];
	}): Promise<void> {
		if (!this.threadId) throw new T3ClientError('Task has no thread yet', 'protocol');
		// What T3's own client sends by default: the server starts the message now,
		// or delivers it once the active run ends. `queue_after_active` is T3's
		// explicit "queue" choice, which parks the message in the thread's queue,
		// and deciding it here from local (possibly stale) state misfires.
		await this.rpc('orchestration.dispatchCommand', {
			type: 'message.dispatch',
			commandId: randomUUID(),
			createdBy: 'user',
			creationSource: 'web',
			threadId: this.threadId,
			messageId: message.id,
			text: message.text,
			attachments: message.attachments ?? [],
			deliveryIntent: 'auto',
			dispatchMode: { type: 'start_immediately' }
		});
	}

	async respond(input: {
		requestId: string;
		decision?: string;
		answers?: Record<string, string>;
		feedback?: string;
	}): Promise<void> {
		if (!this.threadId) throw new T3ClientError('Task has no thread yet', 'protocol');
		await this.rpc('orchestration.dispatchCommand', {
			type: 'runtime-request.respond',
			commandId: randomUUID(),
			threadId: this.threadId,
			requestId: input.requestId,
			...(input.decision ? { decision: input.decision } : {}),
			...(input.answers ? { answers: input.answers } : {}),
			...(input.feedback ? { feedback: input.feedback } : {})
		});
	}

	/**
	 * Answers a `secret_request` item: T3 stores the secret for the agent's
	 * commands. A request with `fields` takes every value by field name. Without
	 * an answer, declines it. The secret is never kept here.
	 */
	async answerSecret(
		turnItemId: string,
		secret: string | Record<string, string> | undefined
	): Promise<void> {
		if (!this.threadId) throw new T3ClientError('Task has no thread yet', 'protocol');
		await this.rpc('secrets.answerRequest', {
			threadId: this.threadId,
			turnItemId,
			answer:
				secret === undefined
					? { type: 'decline' }
					: typeof secret === 'string'
						? { type: 'save', secret }
						: { type: 'save', values: secret }
		});
	}

	/**
	 * Declines a `link_request` item (the agent asked to pair another T3
	 * machine). Linking itself needs a pairing code from that machine, which
	 * only T3 Code's own UI collects. Needs the token's `access:write` scope.
	 */
	async declineLink(turnItemId: string): Promise<void> {
		if (!this.threadId) throw new T3ClientError('Task has no thread yet', 'protocol');
		await this.rpc('peerLinks.answerRequest', {
			threadId: this.threadId,
			turnItemId,
			answer: { type: 'decline' }
		});
	}

	/**
	 * Run the user stopped here. Until T3 reports it ended, renders must not
	 * reopen a live stream for it (that would undo the Stop).
	 */
	private interruptedRunId: string | null = null;

	private interruptRun(runId: string): void {
		if (!this.threadId || this.stopped) return;
		this.interruptedRunId = runId;
		this.rpc('orchestration.dispatchCommand', {
			type: 'run.interrupt',
			commandId: randomUUID(),
			threadId: this.threadId,
			runId,
			holdQueue: true
		}).catch((e) => {
			// The run keeps going; let the next render show it streaming again.
			if (this.interruptedRunId === runId) this.interruptedRunId = null;
			this.recordError(e);
		});
	}

	// ── live turn (stream registry) ─────────────────────────────────────

	/**
	 * Opens the chat stream for the reply to `userMessageId` before the remote
	 * run exists, so the POST /api/chat response can attach to it immediately.
	 */
	beginTurn(userMessageId: string): void {
		// A reply still streaming for an earlier message keeps updating in the
		// DB; only its live stream is handed over to the new turn.
		if (this.live) this.endLive({ interrupted: false });
		// A pending idle stop would end this turn while it is being sent.
		this.cancelIdleStop();
		this.openLive(this.localMessageId(`${userMessageId}:reply`), userMessageId, null);
	}

	/** Ends a turn that never started remotely (e.g. launch failed). */
	failTurn(): void {
		this.dropUnboundTurn();
	}

	/** Ends the live turn if it has no run yet, removing its still-empty reply. */
	private dropUnboundTurn(): void {
		const live = this.live;
		if (!live || live.runId) return;
		this.endLive({ interrupted: false });
		this.db
			.prepare("DELETE FROM messages WHERE id = ? AND conversation_id = ? AND parts = '[]'")
			.run(live.messageId, this.conversationId);
	}

	/**
	 * Message ids are derived from data the remote T3 server controls (run
	 * userMessageIds), so a row is only ours to touch if it belongs to this
	 * conversation — otherwise a hostile or shared T3 server could overwrite
	 * another conversation's (or user's) messages.
	 */
	private ownMessage(id: string): ReturnType<typeof getMessage> {
		const row = getMessage(this.db, id);
		return row && row.conversation_id === this.conversationId ? row : undefined;
	}

	/** {@link ownMessage} without the (possibly huge) parts. */
	private ownMessageMeta(id: string): MessageMeta | undefined {
		const row = getMessageMeta(this.db, id);
		return row && row.conversation_id === this.conversationId ? row : undefined;
	}

	/** A reply's stored status: as last written here when known, else read (without its parts). */
	private storedStatus(id: string): string | undefined {
		const known = this.persisted.get(id)?.row;
		if (known && this.isOwnMessage(id)) return known.status;
		return this.ownMessageMeta(id)?.status;
	}

	private isForeignMessage(id: string): boolean {
		const owner = messageConversationId(this.db, id);
		return owner !== undefined && owner !== this.conversationId;
	}

	private isOwnMessage(id: string): boolean {
		return messageConversationId(this.db, id) === this.conversationId;
	}

	/**
	 * The row id for a message id derived from the thread. Several conversations
	 * can follow the same thread (e.g. two users connected to one T3 server), and
	 * message ids are global: once another conversation holds the plain id, this
	 * one stores the message under an id scoped to itself instead. A scoped row
	 * that already exists wins, so the choice stays stable when the other
	 * conversation goes away.
	 */
	private localMessageId(remoteId: string): string {
		const scoped = `${this.conversationId}:${remoteId}`;
		if (this.isOwnMessage(scoped)) return scoped;
		return this.isForeignMessage(remoteId) ? scoped : remoteId;
	}

	private openLive(messageId: string, userMessageId: string | null, runId: string | null): void {
		if (this.isForeignMessage(messageId)) {
			log.warn('t3 reply id collides with another conversation; not streaming', {
				conversationId: this.conversationId
			});
			return;
		}
		const controller = new AbortController();
		registerStream(this.conversationId, controller);
		const turn: LiveTurn = {
			controller,
			messageId,
			userMessageId,
			runId,
			interruptWhenBound: false,
			emitted: new Map(),
			bindTimer: null
		};
		this.live = turn;
		if (!runId) this.armBindTimer(turn);
		if (messageConversationId(this.db, messageId) === undefined) {
			createMessage(this.db, {
				id: messageId,
				conversationId: this.conversationId,
				role: 'assistant',
				parts: [],
				status: 'partial'
			});
			this.orderDirty = true;
			// A new reply means a new turn (e.g. one started on T3 itself, with no
			// local user message): it orders the sidebar like a sent message does.
			if (!this.quietHistory) touchConversation(this.db, this.conversationId);
		} else {
			reopenMessage(this.db, messageId);
			const prev = this.persisted.get(messageId);
			if (prev?.row) prev.row = { ...prev.row, status: 'partial', error: null };
		}
		appendChunk(this.conversationId, { type: 'start', messageId }, controller);
		publishServerEvent(this.userId, {
			type: 'chat.stream.started',
			conversationId: this.conversationId,
			startedAt: getStreamStartedAt(this.conversationId) ?? Date.now()
		});
		controller.signal.addEventListener('abort', () => this.onLiveAborted(turn), { once: true });
	}

	private onLiveAborted(turn: LiveTurn): void {
		if (this.live !== turn) return;
		// On shutdown the remote agent keeps working; we pick it up on restart.
		if (!shuttingDown) {
			if (turn.runId) this.interruptRun(turn.runId);
			else turn.interruptWhenBound = true;
		}
		if (turn.interruptWhenBound && !shuttingDown) {
			// Keep the turn registered until the run appears, then interrupt it.
			this.endLive({ interrupted: true, keepPendingInterrupt: true });
			return;
		}
		this.endLive({ interrupted: true });
	}

	private pendingInterruptFor: string | null = null;

	/**
	 * Ends a turn still waiting for its run after {@link UNBOUND_TURN_TIMEOUT_MS}.
	 * A message queued behind another active run may legitimately wait longer.
	 */
	private armBindTimer(turn: LiveTurn): void {
		turn.bindTimer = setTimeout(() => {
			turn.bindTimer = null;
			if (this.live !== turn || turn.runId) return;
			if (this.hasSnapshot && activeRun(this.state)) {
				this.armBindTimer(turn);
				return;
			}
			this.endLive({
				interrupted: true,
				errorText: UNBOUND_TURN_ERROR,
				settleError: UNBOUND_TURN_ERROR
			});
		}, UNBOUND_TURN_TIMEOUT_MS);
		turn.bindTimer.unref?.();
	}

	private endLive(opts: {
		interrupted: boolean;
		errorText?: string;
		keepPendingInterrupt?: boolean;
		/**
		 * The follower lets go of a run that hasn't finished: a reply still marked
		 * partial is settled as failed with this error, as a dead response would
		 * be (see finalizeInterruptedMessages). Not on shutdown, where the run is
		 * picked up again on restart.
		 */
		settleError?: string;
	}): void {
		const turn = this.live;
		if (!turn) return;
		this.live = null;
		if (turn.bindTimer) clearTimeout(turn.bindTimer);
		turn.bindTimer = null;
		if (opts.keepPendingInterrupt && turn.userMessageId) {
			this.pendingInterruptFor = turn.userMessageId;
		}
		if (opts.settleError && !shuttingDown && this.storedStatus(turn.messageId) === 'partial') {
			updateMessage(this.db, turn.messageId, { status: 'failed', error: opts.settleError });
			// A later render of the run must write its state again.
			this.persisted.delete(turn.messageId);
		}
		const emit = (chunk: UIMessageChunk) =>
			appendChunk(this.conversationId, chunk, turn.controller);
		for (const [key, part] of turn.emitted) {
			if (!key.startsWith('x:') && part.started && !part.ended) {
				const kind = key.startsWith('r:') ? 'reasoning' : 'text';
				emit({ type: `${kind}-end`, id: key.slice(2) } as UIMessageChunk);
			}
		}
		if (opts.errorText) emit({ type: 'error', errorText: opts.errorText });
		emit({ type: 'finish' });
		markDone(this.conversationId, turn.controller);
		releaseStream(this.conversationId, turn.controller);
		publishServerEvent(this.userId, {
			type: 'chat.stream.finished',
			conversationId: this.conversationId
		});
		// The idle stop is held off while a turn is live; re-check it now.
		if (this.hasSnapshot) this.scheduleRender();
	}

	/** Emits the chunks that turn what the client has seen into `entries`. */
	private emitDiff(turn: LiveTurn, entries: RenderedEntry[]): void {
		const emit = (chunk: UIMessageChunk) =>
			appendChunk(this.conversationId, chunk, turn.controller);
		for (const { key, part } of entries) {
			if (part.type === 'text' || part.type === 'reasoning') {
				const kind = part.type;
				const emittedKey = `${kind === 'reasoning' ? 'r' : 't'}:${key}`;
				let rec = turn.emitted.get(emittedKey);
				if (!rec) {
					rec = { started: true, sent: '', ended: false };
					turn.emitted.set(emittedKey, rec);
					emit({ type: `${kind}-start`, id: key } as UIMessageChunk);
				}
				// T3 sends cumulative text; forward only what's new. A non-append
				// rewrite can't be expressed as a delta — the persisted message
				// (reloaded when the stream finishes) has the correct text.
				if (!rec.ended && part.text.length > rec.sent.length && part.text.startsWith(rec.sent)) {
					emit({
						type: `${kind}-delta`,
						id: key,
						delta: part.text.slice(rec.sent.length)
					} as UIMessageChunk);
					rec.sent = part.text;
				}
				if (part.state === 'done' && !rec.ended) {
					rec.ended = true;
					emit({ type: `${kind}-end`, id: key } as UIMessageChunk);
				}
				continue;
			}
			const emittedKey = `x:${key}`;
			let rec = turn.emitted.get(emittedKey);
			if (!rec) {
				rec = { started: true, sent: '', ended: false };
				turn.emitted.set(emittedKey, rec);
			}
			if (rec.ended) continue;
			// A running tool's input can change (a subagent's progress lives there),
			// so send it again whenever it does; the client updates the part in place.
			const inputJson = JSON.stringify(part.input ?? null);
			if (inputJson !== rec.sent) {
				rec.sent = inputJson;
				emit({
					type: 'tool-input-available',
					toolCallId: part.toolCallId,
					toolName: part.toolName,
					input: part.input,
					dynamic: true
				});
			}
			if (part.state === 'output-available') {
				rec.ended = true;
				emit({
					type: 'tool-output-available',
					toolCallId: part.toolCallId,
					output: part.output,
					dynamic: true
				});
			} else if (part.state === 'output-error') {
				rec.ended = true;
				emit({
					type: 'tool-output-error',
					toolCallId: part.toolCallId,
					errorText: part.errorText ?? 'Failed',
					dynamic: true
				});
			}
		}
	}

	// ── rendering ───────────────────────────────────────────────────────

	private markDirty(runs: string | 'all' | null | ReadonlySet<string>): void {
		if (runs === 'all') this.allRunsDirty = true;
		else if (typeof runs === 'string') this.dirtyRuns.add(runs);
		else if (runs) for (const runId of runs) this.dirtyRuns.add(runId);
	}

	private scheduleRender(): void {
		if (this.renderTimer || this.stopped) return;
		this.renderTimer = setTimeout(() => {
			this.renderTimer = null;
			try {
				this.render();
			} catch (e) {
				this.allRunsDirty = true;
				log.error('Failed to render coding task', {
					conversationId: this.conversationId,
					error: e instanceof Error ? e.message : String(e)
				});
			}
		}, RENDER_DEBOUNCE_MS);
		this.renderTimer.unref?.();
	}

	/**
	 * Mirrors the user message of a run that was sent from T3 itself, but not
	 * the notices the agent's runtime sends itself (they'd read as if the user
	 * wrote them). Its place in the chat is settled by orderMessages.
	 */
	private mirrorUserMessage(run: Rec, now: number): 'created' | 'removed' | null {
		const db = this.db;
		const userMessageId = typeof run.userMessageId === 'string' ? run.userMessageId : null;
		if (!userMessageId) return null;
		const localUserMessageId = this.localMessageId(userMessageId);
		if (isAgentNotification(this.state, userMessageId)) {
			if (this.ownMessageMeta(localUserMessageId)?.role !== 'user') return null;
			// Mirrored before notices were told apart.
			db.prepare('DELETE FROM messages WHERE id = ? AND conversation_id = ?').run(
				localUserMessageId,
				this.conversationId
			);
			return 'removed';
		}
		if (messageConversationId(db, localUserMessageId) !== undefined) return null;
		const text = messageText(this.state, userMessageId);
		if (!text) return null;
		this.createUserMessage(localUserMessageId, text, run.requestedAt, now);
		return 'created';
	}

	/** Stores a user message sent on T3 at `sentAt` (not later than now: T3's clock may be ahead). */
	private createUserMessage(id: string, text: string, sentAt: unknown, now: number): void {
		createMessage(this.db, {
			id,
			conversationId: this.conversationId,
			role: 'user',
			parts: [{ type: 'text', text }],
			createdAt: Math.min(Date.parse(String(sentAt)) || now, now)
		});
		this.orderDirty = true;
	}

	/**
	 * Puts the chat's messages in the thread's order. They are added at the end
	 * as they come in, which isn't where they belong when T3 delivered them
	 * elsewhere (e.g. a message for the running run, with another one already
	 * waiting behind it). True when any moved.
	 */
	private orderMessages(): boolean {
		if (!this.orderDirty) return false;
		const stored = new Set(listActivePathIds(this.db, this.conversationId));
		const ids = threadMessageOrder(this.state).map((id) => {
			const scoped = `${this.conversationId}:${id}`;
			return stored.has(scoped) ? scoped : id;
		});
		const moved = orderActivePath(this.db, this.conversationId, ids);
		this.orderDirty = false;
		return moved;
	}

	/**
	 * Mirrors a message added to a run mid-run from T3 itself (one sent from
	 * Chatty is already stored). True when created.
	 */
	private mirrorSegmentMessage(segment: RunSegment, now: number): boolean {
		const remoteId = segment.userMessageId;
		if (!remoteId || !segment.item) return false;
		const id = this.localMessageId(remoteId);
		if (messageConversationId(this.db, id) !== undefined) return false;
		const itemText = typeof segment.item.text === 'string' ? segment.item.text : null;
		const text = messageText(this.state, remoteId) ?? itemText;
		if (!text) return false;
		this.createUserMessage(id, text, segment.item.startedAt ?? segment.item.updatedAt, now);
		return true;
	}

	/**
	 * On a reply's first render here, takes the outputs its stored row already
	 * holds for omitted outputs that aren't in memory (see storedOutputs).
	 * Fetched outputs live only in memory, so without this a new follower (after
	 * a restart or an idle stop) would save "Output not loaded" over outputs an
	 * earlier one fetched. Returns the rows it read, for persistSegment, and
	 * whether any output was taken (the run then needs rendering again).
	 */
	private seedStoredOutputs(
		segments: RunSegment[],
		replyIds: string[]
	): { rows: Map<string, StoredReply>; seeded: boolean } {
		const rows = new Map<string, StoredReply>();
		let seeded = false;
		for (const [i, segment] of segments.entries()) {
			const id = replyIds[i];
			if (this.outputsChecked.has(id)) continue;
			this.outputsChecked.add(id);
			if (!hasUnloadedOutput(segment.entries)) continue;
			const row = this.ownMessage(id);
			if (!row) continue;
			rows.set(id, { parts: row.parts, status: row.status, error: row.error });
			for (const [itemId, output] of storedOutputs(segment.entries, JSON.parse(row.parts))) {
				this.commandOutputs.set(itemId, output);
				seeded = true;
			}
		}
		return { rows, seeded };
	}

	/** What a reply's row holds, with its parts compared to `json` in SQL rather than read. */
	private storedReply(messageId: string, json: string): StoredReply | undefined {
		const row = compareMessageParts(this.db, messageId, this.conversationId, json);
		return row && { parts: row.partsEqual ? json : null, status: row.status, error: row.error };
	}

	/** Renders `runId` again once its throttled save is due, in `wait` ms. */
	private scheduleFlush(runId: string, wait: number): void {
		this.flushRuns.add(runId);
		const at = Date.now() + wait;
		if (this.flushTimer) {
			if (this.flushAt <= at) return;
			clearTimeout(this.flushTimer);
		}
		this.flushAt = at;
		this.flushTimer = setTimeout(() => {
			this.flushTimer = null;
			this.markDirty(this.flushRuns);
			this.flushRuns.clear();
			this.scheduleRender();
		}, wait);
		this.flushTimer.unref?.();
	}

	/**
	 * Saves one segment of a run as the reply `messageId` (throttled while the
	 * run streams) and streams it when it's the live reply. Earlier segments
	 * ended when the next message came in; the last one carries the run's
	 * status. `stored` is the reply's row when this render already read it.
	 * True when the reply was created.
	 */
	private persistSegment(
		run: Rec,
		segment: RunSegment,
		messageId: string,
		isLast: boolean,
		now: number,
		stored?: StoredReply
	): boolean {
		if (this.isForeignMessage(messageId)) return false;
		const db = this.db;
		const runId = String(run.id);
		const entries = segment.entries;
		const parts = entries.map((e) => e.part);
		if (this.live?.messageId === messageId) this.emitDiff(this.live, entries);
		this.projectRenders(run, segment, parts);

		const finished = isRunFinished(run);
		const status = !isLast
			? 'complete'
			: finished
				? run.status === 'failed'
					? 'failed'
					: 'complete'
				: 'partial';
		// The run's first reply is saved even when empty once the run ends; a
		// message added mid-run gets one only when the agent got to it.
		const first = segment.item === null;
		const json = JSON.stringify(parts);
		const shape = entryShape(entries);
		const pages = parts.filter((part) => readHtmlRender(part) !== null).length;
		const prev = this.persisted.get(messageId);
		const changed = !prev || prev.json !== json || prev.status !== status;
		// Every save rewrites the whole row, so a streaming reply is saved less
		// often the larger it gets. A finished run or a changed status is saved
		// at once; a new entry, or one changing state (a tool call completing),
		// after the base interval, so a reload mid-run still shows recent steps.
		// A finished html_render page is saved at once: the chat was just told about
		// it and loads it by looking it up in the saved reply.
		const wait =
			!prev || finished || prev.status !== status || prev.pages !== pages
				? 0
				: Math.max(
						0,
						prev.at +
							(prev.shape !== shape
								? PERSIST_INTERVAL_MS
								: partialSaveIntervalMs(json.length, PERSIST_INTERVAL_MS)) -
							now
					);
		const due = wait === 0;
		let created = false;
		if (
			changed &&
			due &&
			(parts.length > 0 || (first && finished) || this.isOwnMessage(messageId))
		) {
			// The row may have been removed meanwhile (e.g. its branch deleted).
			const existing: StoredReply | undefined =
				prev?.row && this.isOwnMessage(messageId)
					? prev.row
					: (stored ?? this.storedReply(messageId, json));
			let row: StoredReply | null = existing ?? null;
			const error =
				isLast && finished && run.status !== 'completed' ? runFailureText(this.state, run) : null;
			if (existing) {
				// Progress on an existing reply isn't new activity: the sidebar orders
				// by when a turn started (as for normal chats), so a running task keeps
				// its place instead of jumping up on every save.
				// A finished run whose items were partly evicted (very long threads)
				// renders incomplete: keep the parts saved while they were all known.
				const keepParts = finished && runItemsEvicted(this.state, runId);
				const partsChanged = !keepParts && existing.parts !== json;
				if (partsChanged || existing.status !== status || existing.error !== error) {
					// Only the parts of a streaming reply changed: one plain UPDATE.
					const partsOnly =
						partsChanged &&
						status === 'partial' &&
						existing.status === status &&
						existing.error === error;
					if (!partsOnly || !updateMessageParts(db, messageId, json)) {
						updateMessage(db, messageId, keepParts ? { status, error } : { parts, status, error });
					}
					row = { parts: keepParts ? existing.parts : json, status, error };
					// Nothing streams this reply (e.g. a background subagent still at
					// work after its turn ended), so tell an open chat to reload it.
					if (this.live?.messageId !== messageId) {
						publishServerEvent(this.userId, {
							type: 'chat.messages.updated',
							conversationId: this.conversationId
						});
					}
				}
			} else if (parts.length > 0 || (first && finished)) {
				const userMessage = first
					? undefined
					: this.ownMessageMeta(this.localMessageId(segment.userMessageId!));
				createMessage(db, {
					id: messageId,
					conversationId: this.conversationId,
					role: 'assistant',
					parts,
					status,
					error,
					createdAt: first
						? (Date.parse(String(run.startedAt ?? run.requestedAt)) || now) + 1
						: (userMessage?.created_at ?? now) + 1
				});
				this.orderDirty = true;
				row = { parts: json, status, error };
				created = true;
			}
			this.persisted.set(messageId, { json, at: now, status, shape, pages, row });
		} else if (changed && !due) {
			this.scheduleFlush(runId, wait);
		}
		return created;
	}

	/**
	 * Hands the segment's finished html_render pages to the chat's canvas, once each
	 * (PLAN.md §6.4). Loading a page can take a T3 round trip, so it runs in the background.
	 */
	private projectRenders(run: Rec, segment: RunSegment, parts: readonly unknown[]): void {
		const remoteUser = segment.item === null ? run.userMessageId : segment.userMessageId;
		const started = Date.parse(String(run.startedAt ?? run.requestedAt));
		for (const raw of parts) {
			const part = raw as StoredPart;
			const id = part.toolCallId;
			if (!id || this.projectedRenders.has(id)) continue;
			if (!readHtmlRender({ ...part, type: part.type ?? '' })) continue;
			const render = {
				part: { ...part, toolCallId: id },
				turnId: typeof remoteUser === 'string' ? this.localMessageId(remoteUser) : null,
				runStartedAt: Number.isFinite(started) ? started : null,
				runFinished: isRunFinished(run)
			};
			const verdict = wantsProjection(this.db, this.conversationId, render);
			if (verdict === 'later') continue;
			this.projectedRenders.add(id);
			if (verdict === 'no') continue;
			projectRender(this.db, this.userId, this.conversationId, render).catch((e: unknown) => {
				// Allow another try on a later render pass.
				this.projectedRenders.delete(id);
				log.warn('Could not put an html_render page on the canvas', {
					conversationId: this.conversationId,
					error: e instanceof Error ? e.message : String(e)
				});
			});
		}
	}

	private render(): void {
		if (!this.hasSnapshot) return;
		const db = this.db;
		const conversation = getConversation(db, this.userId, this.conversationId);
		if (!conversation) {
			this.stop();
			return;
		}
		const runs = sortedRuns(this.state);
		const now = Date.now();
		let touched = false;
		let removedNotices = false;
		const allDirty = this.allRunsDirty;
		const dirty = new Set(this.dirtyRuns);
		this.allRunsDirty = false;
		this.dirtyRuns.clear();

		// Bind a pre-opened turn to its run, or open one for a run started elsewhere.
		const active = activeRun(this.state);
		if (this.live && !this.live.runId && this.live.userMessageId) {
			const userMessageId = this.live.userMessageId;
			// Sent while another run was active, T3 adds the message to that run
			// rather than starting one for it: the run's work after the message is
			// its reply (see renderRunSegments), streamed by this turn.
			const run = runForUserMessage(this.state, userMessageId);
			if (run) this.live.runId = String(run.id);
		}
		// Its run is gone (thread deleted remotely, dropped from a snapshot, evicted):
		// nothing would ever finish this turn.
		if (this.live?.runId && !this.state.runs.has(this.live.runId)) {
			this.endLive({ interrupted: true, errorText: RUN_GONE_ERROR, settleError: RUN_GONE_ERROR });
		}
		if (this.pendingInterruptFor) {
			const run = runs.find((r) => r.userMessageId === this.pendingInterruptFor);
			if (run) {
				this.pendingInterruptFor = null;
				if (isRunActive(run)) this.interruptRun(String(run.id));
			}
		}
		if (
			!this.live &&
			active &&
			String(active.id) !== this.interruptedRunId &&
			!hasActiveStream(this.conversationId) &&
			!shuttingDown
		) {
			const replyId = this.localMessageId(replyMessageId(active));
			if (!this.isForeignMessage(replyId)) {
				// The run's user message goes first, or the reply would precede it.
				const mirrored = this.mirrorUserMessage(active, now);
				if (mirrored === 'created') touched = true;
				else if (mirrored === 'removed') removedNotices = true;
				this.openLive(replyId, null, String(active.id));
			}
		}

		// Read once per render: answers only change when the user responds.
		const answers = getCodingRequestAnswers(this.db, this.conversationId);
		for (const run of runs) {
			const runId = String(run.id);
			if (!allDirty && !dirty.has(runId) && this.live?.runId !== runId) continue;
			// Still in T3's queue behind the active run: shown once the agent gets to it.
			if (run.status === 'queued' && run !== active && this.live?.runId !== runId) continue;
			const mirrored = this.mirrorUserMessage(run, now);
			if (mirrored === 'created') touched = true;
			else if (mirrored === 'removed') removedNotices = true;

			const finished = isRunFinished(run);
			let segments = renderRunSegments(this.state, run, this.commandOutputs, answers);
			const replyIds = segments.map((segment, i) =>
				this.localMessageId(i === 0 ? replyMessageId(run) : `${segment.userMessageId}:reply`)
			);
			const stored = this.seedStoredOutputs(segments, replyIds);
			// Outputs don't change how a run splits into segments, so the ids hold.
			if (stored.seeded) {
				segments = renderRunSegments(this.state, run, this.commandOutputs, answers);
			}
			// A message was added mid-run: what the agent does from here on answers it, so
			// stream that reply instead. At once rather than with the agent's next step, so
			// an open chat shows the message where it was sent.
			const last = segments.length - 1;
			if (
				last > 0 &&
				this.live?.runId === runId &&
				this.live.messageId !== replyIds[last] &&
				!finished &&
				!this.isForeignMessage(replyIds[last])
			) {
				this.endLive({ interrupted: false });
				if (this.mirrorSegmentMessage(segments[last], now)) touched = true;
				this.openLive(replyIds[last], segments[last].userMessageId, runId);
			}
			for (const [i, segment] of segments.entries()) {
				if (i > 0 && this.mirrorSegmentMessage(segment, now)) touched = true;
				const saved = stored.rows.get(replyIds[i]);
				if (this.persistSegment(run, segment, replyIds[i], i === last, now, saved)) {
					touched = true;
				}
			}

			if (finished && this.live?.runId === runId) {
				// Announced before the stream finishes, as for normal chats: clients
				// read a finish without it as an error or stop (see chat/queue.ts).
				if (run.status === 'completed') {
					publishServerEvent(this.userId, {
						type: 'chat.message_completed',
						conversationId: this.conversationId
					});
				}
				this.endLive({
					interrupted: run.status !== 'completed',
					errorText:
						run.status === 'failed' ? (runFailureText(this.state, run) ?? undefined) : undefined
				});
			}
		}

		const moved = this.orderMessages();
		if (touched && !this.quietHistory) touchConversation(db, this.conversationId);
		if (touched || moved || removedNotices) {
			publishServerEvent(this.userId, {
				type: 'chat.messages.updated',
				conversationId: this.conversationId
			});
		}
		this.quietHistory = false;
		this.syncSummary();
		this.syncThreadState(runs);
		this.scheduleDiffRefresh(runs);
		this.fetchMissingOutputs(runs);
	}

	// ── change size (+/-) ───────────────────────────────────────────────

	/** Re-reads the change size on the first render and whenever edits or runs finish. */
	private scheduleDiffRefresh(runs: Rec[]): void {
		let edits = 0;
		for (const item of itemsOfType(this.state, 'file_change')) {
			if (item.status !== 'running') edits++;
		}
		const finished = runs.filter(isRunFinished).length;
		const key = `${finished}:${edits}:${String(this.state.thread?.worktreePath ?? '')}`;
		if (key === this.diffKey) return;
		this.diffKey = key;
		if (this.diffTimer) clearTimeout(this.diffTimer);
		this.diffTimer = setTimeout(() => {
			this.diffTimer = null;
			void this.refreshDiff();
		}, DIFF_DEBOUNCE_MS);
		this.diffTimer.unref?.();
	}

	private async refreshDiff(): Promise<void> {
		if (this.stopped) return;
		if (this.diffInFlight) {
			this.diffRerun = true;
			return;
		}
		this.diffInFlight = true;
		try {
			const worktree = this.state.thread?.worktreePath;
			const cwd =
				typeof worktree === 'string' && worktree ? worktree : await this.projectWorkspaceRoot();
			if (!cwd) return;
			const diff = parseDiffStat(await this.rpc('vcs.refreshStatus', { cwd, localOnly: true }));
			if (!diff) return;
			const row = getCodingConversation(this.db, this.conversationId);
			if (
				!row ||
				(row.diff_insertions === diff.insertions && row.diff_deletions === diff.deletions)
			) {
				return;
			}
			updateCodingConversation(this.db, this.conversationId, { diff });
			publishServerEvent(this.userId, {
				type: 'coding.task.updated',
				conversationId: this.conversationId
			});
		} catch (e) {
			if (!this.diffWarned) {
				this.diffWarned = true;
				log.warn('Could not read the change size of a coding task', {
					conversationId: this.conversationId,
					error: e instanceof Error ? e.message : String(e)
				});
			}
		} finally {
			this.diffInFlight = false;
			if (this.diffRerun) {
				this.diffRerun = false;
				void this.refreshDiff();
			}
		}
	}

	private async projectWorkspaceRoot(): Promise<string | null> {
		if (this.projectRoot !== undefined) return this.projectRoot;
		const row = getCodingConversation(this.db, this.conversationId);
		const body = (await t3HttpGet(
			this.env.base_url,
			decryptSecret(this.env.token_enc),
			'/api/projects'
		)) as { projects?: { id?: unknown; workspaceRoot?: unknown }[] } | null;
		const project = (Array.isArray(body?.projects) ? body.projects : []).find(
			(p) => p?.id === row?.project_id
		);
		this.projectRoot = typeof project?.workspaceRoot === 'string' ? project.workspaceRoot : null;
		return this.projectRoot;
	}

	/** Mirrors the thread's title, pinned, settled and read state (see ./thread-state.ts). */
	private syncThreadState(runs: Rec[]): void {
		const latest = runs.at(-1);
		const remote = remoteThreadState(this.state.thread, {
			completedAt:
				latest && isRunFinished(latest) ? Date.parse(String(latest.completedAt)) || null : null,
			running: activeRun(this.state) !== null
		});
		const json = JSON.stringify(remote);
		if (json === this.lastRemoteStateJson) return;
		this.lastRemoteStateJson = json;
		if (reconcileThreadState(this.db, this.userId, this.conversationId, remote)) {
			queueThreadStatePush(this.db, this.userId, [this.conversationId]);
		}
	}

	private syncSummary(): void {
		const summary = summarizeTask(this.state);
		const json = JSON.stringify(summary);
		const statusChanged = summary.status !== this.lastStatus;
		if (json !== this.lastSummaryJson) {
			this.lastSummaryJson = json;
			updateCodingConversation(this.db, this.conversationId, {
				status: summary.status,
				branch: summary.branch,
				prUrl: summary.prUrl,
				prState: summary.prState,
				pendingRequest: summary.pendingRequest,
				runStartedAt: summary.runStartedAt,
				context: summary.context,
				lastSequence: this.state.lastSequence ?? undefined,
				lastError: null
			});
			publishServerEvent(this.userId, {
				type: 'coding.task.updated',
				conversationId: this.conversationId
			});
		}
		if (statusChanged) {
			const was = this.lastStatus;
			this.lastStatus = summary.status;
			const ended =
				(was === 'running' ||
					was === 'awaiting_input' ||
					was === 'starting' ||
					was === 'waiting') &&
				(summary.status === 'idle' ||
					summary.status === 'failed' ||
					summary.status === 'interrupted');
			if (summary.status === 'awaiting_input') {
				publishServerEvent(this.userId, {
					type: 'coding.task.awaiting_input',
					conversationId: this.conversationId
				});
			}
			if (ended) {
				publishServerEvent(this.userId, {
					type: 'coding.thread.finished',
					conversationId: this.conversationId,
					status:
						summary.status === 'idle'
							? 'completed'
							: summary.status === 'failed'
								? 'failed'
								: 'interrupted',
					branch: summary.branch,
					prUrl: summary.prUrl,
					agentRunId: getRunningAgentRunByConversation(this.db, this.conversationId)?.id
				});
			}
		}
		if (
			summary.status === 'running' ||
			summary.status === 'awaiting_input' ||
			// The agent resumes when its background work reports back.
			summary.status === 'waiting' ||
			this.live ||
			// Background subagents keep reporting after the turn that started them.
			hasRunningSubagent(this.state)
		) {
			this.cancelIdleStop();
		} else {
			this.scheduleIdleStop();
		}
	}

	/** Command and tool output is omitted from the live stream; fetch it once per item. */
	private fetchMissingOutputs(runs: Rec[]): void {
		if (!this.threadId) return;
		// Turn items are capped (see projection.ts); drop outputs of evicted ones.
		if (this.commandOutputs.size > MAX_THREAD_RECORDS) {
			for (const id of this.commandOutputs.keys()) {
				if (!this.state.turnItems.has(id)) this.commandOutputs.delete(id);
			}
		}
		for (const id of this.failedOutputs.keys()) {
			if (!this.state.turnItems.has(id)) this.failedOutputs.delete(id);
		}
		const now = Date.now();
		const recent = runs
			.slice(-OUTPUT_FETCH_RUNS)
			.flatMap((run) => runItems(this.state, String(run.id)));
		for (const item of recent) {
			const id = String(item.id);
			if (
				(item.type !== 'command_execution' && item.type !== 'dynamic_tool') ||
				item.outputOmitted !== true ||
				(item.status !== 'completed' && item.status !== 'failed') ||
				this.commandOutputs.has(id) ||
				this.fetchingOutputs.has(id)
			) {
				continue;
			}
			// A failed fetch is retried on a later render, spaced out and a few times only.
			const failed = this.failedOutputs.get(id);
			if (failed && (failed.attempts >= MAX_OUTPUT_ATTEMPTS || now - failed.at < OUTPUT_RETRY_MS)) {
				continue;
			}
			this.fetchingOutputs.add(id);
			const runId = String(item.runId);
			this.outputQueue.push({ id, runId });
			const fetches = this.runOutputFetches.get(runId);
			if (fetches) fetches.pending++;
			else this.runOutputFetches.set(runId, { pending: 1, loaded: false });
		}
		this.pumpOutputFetches();
	}

	/**
	 * One of the run's output fetches ended. Once none is left, a run that got
	 * output is rendered (and saved) again: once for the batch, not per output.
	 */
	private outputFetchEnded(runId: string, loaded: boolean): void {
		const fetches = this.runOutputFetches.get(runId);
		if (!fetches) return;
		fetches.loaded ||= loaded;
		if (--fetches.pending > 0) return;
		this.runOutputFetches.delete(runId);
		if (fetches.loaded && !this.stopped) {
			this.markDirty(runId);
			this.scheduleRender();
		}
	}

	/** Starts queued output fetches, at most {@link MAX_OUTPUT_FETCHES} at a time. */
	private pumpOutputFetches(): void {
		while (this.activeOutputFetches < MAX_OUTPUT_FETCHES && this.outputQueue.length > 0) {
			const { id, runId } = this.outputQueue.shift()!;
			// Evicted, or the follower stopped, while it waited.
			if (this.stopped || !this.threadId || !this.state.turnItems.has(id)) {
				this.fetchingOutputs.delete(id);
				this.outputFetchEnded(runId, false);
				continue;
			}
			this.activeOutputFetches++;
			let loaded = false;
			this.rpc('orchestration.getTurnItem', { threadId: this.threadId, itemId: id })
				.then((result) => {
					this.commandOutputs.set(id, fetchedOutput(result));
					this.failedOutputs.delete(id);
					loaded = true;
				})
				.catch(() => {
					this.failedOutputs.set(id, {
						at: Date.now(),
						attempts: (this.failedOutputs.get(id)?.attempts ?? 0) + 1
					});
				})
				.finally(() => {
					this.fetchingOutputs.delete(id);
					this.activeOutputFetches--;
					this.outputFetchEnded(runId, loaded);
					this.pumpOutputFetches();
				});
		}
	}

	private scheduleIdleStop(): void {
		if (this.idleTimer || this.stopped) return;
		this.idleTimer = setTimeout(() => this.stop(), IDLE_STOP_MS);
		this.idleTimer.unref?.();
	}

	private cancelIdleStop(): void {
		if (this.idleTimer) clearTimeout(this.idleTimer);
		this.idleTimer = null;
	}
}

/**
 * A reply's entries and the state of each: a change here (a new step, a tool
 * call completing) is saved sooner than more text in an existing one.
 */
function entryShape(entries: readonly RenderedEntry[]): string {
	return entries.map((e) => `${e.key}:${e.part.state ?? ''}`).join('\n');
}

// ── registry ─────────────────────────────────────────────────────────────

export function getFollower(conversationId: string): CodingFollower | undefined {
	return followers.get(conversationId);
}

export function ensureFollower(input: {
	conversationId: string;
	userId: string;
	env: CodingEnvironmentRow;
	threadId: string | null;
	/** See {@link CodingFollower.quietHistory}; only applies to a new follower. */
	quietHistory?: boolean;
}): CodingFollower {
	const existing = followers.get(input.conversationId);
	if (existing) {
		existing.updateEnvironment(input.env);
		return existing;
	}
	const follower = new CodingFollower(
		input.conversationId,
		input.userId,
		input.env,
		input.threadId,
		getDb(),
		{ quietHistory: input.quietHistory }
	);
	followers.set(input.conversationId, follower);
	return follower;
}

/** Call before shutdown aborts streams: remote runs must keep going. */
export function prepareCodingShutdown(): void {
	shuttingDown = true;
}

/**
 * Stops followers of an environment that was deleted, disabled or re-pointed,
 * so they don't keep using the old URL and token. Still-relevant ones are
 * re-created on demand (thread sync, next turn) with the current row.
 */
export function stopFollowersForEnvironment(environmentId: string, reason?: string): void {
	for (const follower of [...followers.values()]) {
		if (follower.environmentId === environmentId) follower.stop(reason);
	}
	// Whatever else still holds the old socket (shell watch, one-off calls)
	// fails now rather than keep using the old URL or token.
	closeT3Connections(environmentId);
}

/** Stops every follower and closes every T3 socket (shutdown). */
export function stopAllCodingFollowers(): void {
	for (const follower of [...followers.values()]) follower.stop();
	closeAllT3Connections();
}
