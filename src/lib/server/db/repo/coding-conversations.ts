import type { Db } from '../index.js';
import { createConversation } from './conversations.js';
import type {
	CodingContextUsage,
	CodingConversation,
	CodingDiffStat,
	CodingEffort,
	CodingPendingRequest,
	CodingPullRequestState,
	CodingTaskStatus,
	CodingWorkspaceMode
} from '$lib/coding-environments.js';
import { parseStoredEffort } from '../../t3/effort.js';

export interface CodingConversationRow {
	conversation_id: string;
	environment_id: string | null;
	project_id: string;
	project_title: string;
	thread_id: string | null;
	provider_instance_id: string;
	model: string;
	/** JSON CodingEffort, NULL for the model's default. */
	effort: string | null;
	runtime_mode: string;
	workspace_mode: CodingWorkspaceMode;
	base_branch: string | null;
	branch: string | null;
	pr_url: string | null;
	pr_state: CodingPullRequestState | null;
	status: CodingTaskStatus;
	pending_request: string | null;
	/** JSON object: request id -> what the user answered (see recordCodingRequestAnswer). */
	request_answers: string | null;
	last_sequence: number | null;
	last_error: string | null;
	/** Settled state last agreed with the T3 thread (0/1), NULL if never compared. */
	remote_settled: number | null;
	/** Title last agreed with the T3 thread, NULL if never compared. */
	remote_title: string | null;
	/** Pinned state last agreed with the T3 thread (0/1), NULL if never compared. */
	remote_pinned: number | null;
	/** Snooze end (ms, 0 = not snoozed) last agreed with the T3 thread, NULL if never compared. */
	remote_snoozed_until: number | null;
	/** The thread's `lastVisitedAt` (ms, 0 = never) when last seen, NULL if never seen. */
	remote_visited_at: number | null;
	run_started_at: number | null;
	diff_insertions: number | null;
	diff_deletions: number | null;
	context_tokens: number | null;
	context_length: number | null;
	/** The chat whose `propose_coding_task` call this task was started from. */
	proposed_in: string | null;
	proposed_tool_call_id: string | null;
	/** When the proposing chat got its "finished" notice; NULL until then. */
	proposal_reported_at: number | null;
	/** A draft that starts by itself once its environment is reachable (0/1). */
	auto_start: number;
	created_at: number;
	updated_at: number;
}

function parsePending(raw: string | null): CodingPendingRequest | null {
	if (!raw) return null;
	try {
		return JSON.parse(raw) as CodingPendingRequest;
	} catch {
		return null;
	}
}

export function toPublic(row: CodingConversationRow): CodingConversation {
	return {
		conversationId: row.conversation_id,
		environmentId: row.environment_id,
		projectId: row.project_id,
		projectTitle: row.project_title,
		threadId: row.thread_id,
		providerInstanceId: row.provider_instance_id,
		model: row.model,
		effort: parseStoredEffort(row.effort),
		runtimeMode: row.runtime_mode,
		workspaceMode: row.workspace_mode,
		baseBranch: row.base_branch,
		branch: row.branch,
		prUrl: row.pr_url,
		prState: row.pr_url ? row.pr_state : null,
		status: row.status,
		pendingRequest: parsePending(row.pending_request),
		lastError: row.last_error,
		autoStart: row.status === 'draft' && row.auto_start === 1,
		runStartedAt: row.run_started_at,
		diff:
			row.diff_insertions === null || row.diff_deletions === null
				? null
				: { insertions: row.diff_insertions, deletions: row.diff_deletions },
		context:
			row.context_tokens === null
				? null
				: { tokens: row.context_tokens, length: row.context_length }
	};
}

export function getCodingConversation(
	db: Db,
	conversationId: string
): CodingConversationRow | undefined {
	return db
		.prepare('SELECT * FROM coding_conversations WHERE conversation_id = ?')
		.get(conversationId) as CodingConversationRow | undefined;
}

/** Scoped lookup: only returns the row if the conversation belongs to `userId`. */
export function getCodingConversationForUser(
	db: Db,
	userId: string,
	conversationId: string
): CodingConversationRow | undefined {
	return db
		.prepare(
			`SELECT cc.* FROM coding_conversations cc
			 JOIN conversations c ON c.id = cc.conversation_id
			 WHERE cc.conversation_id = ? AND c.user_id = ? AND c.deleted_at IS NULL`
		)
		.get(conversationId, userId) as CodingConversationRow | undefined;
}

/**
 * The user's (not deleted) conversation for a T3 thread. `remoteEnvironmentId`
 * is the T3 server's own id, as in its thread links; conversations on an
 * environment with that id are preferred, but thread ids are unique so any
 * match of the user's counts (e.g. the environment predates that column).
 */
export function findThreadConversationForUser(
	db: Db,
	userId: string,
	remoteEnvironmentId: string,
	threadId: string
): { conversationId: string; title: string } | undefined {
	return db
		.prepare(
			`SELECT c.id AS conversationId, c.title AS title FROM coding_conversations cc
			 JOIN conversations c ON c.id = cc.conversation_id
			 LEFT JOIN coding_environments e ON e.id = cc.environment_id
			 WHERE cc.thread_id = ? AND c.user_id = ? AND c.deleted_at IS NULL
			 ORDER BY (e.remote_environment_id = ?) DESC, c.updated_at DESC
			 LIMIT 1`
		)
		.get(threadId, userId, remoteEnvironmentId) as
		{ conversationId: string; title: string } | undefined;
}

export interface CreateCodingConversationInput {
	conversationId: string;
	environmentId: string;
	projectId: string;
	projectTitle: string;
	providerInstanceId: string;
	model: string;
	effort?: CodingEffort | null;
	runtimeMode: string;
	workspaceMode: CodingWorkspaceMode;
	baseBranch: string | null;
	/** The chat's `propose_coding_task` call this task starts (at most one task each). */
	proposal?: CodingTaskProposalRef | null;
	/** A draft waits for the user to start it (see `claimCodingDraft`). */
	draft?: boolean;
}

/** A `propose_coding_task` call: the chat it was made in and its tool call id. */
export interface CodingTaskProposalRef {
	conversationId: string;
	toolCallId: string;
}

export function createCodingConversation(
	db: Db,
	input: CreateCodingConversationInput
): CodingConversationRow {
	const now = Date.now();
	db.prepare(
		`INSERT INTO coding_conversations (conversation_id, environment_id, project_id, project_title,
		   provider_instance_id, model, effort, runtime_mode, workspace_mode, base_branch, status,
		   proposed_in, proposed_tool_call_id, auto_start, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
	).run(
		input.conversationId,
		input.environmentId,
		input.projectId,
		input.projectTitle,
		input.providerInstanceId,
		input.model,
		input.effort ? JSON.stringify(input.effort) : null,
		input.runtimeMode,
		input.workspaceMode,
		input.baseBranch,
		input.draft ? 'draft' : 'starting',
		input.proposal?.conversationId ?? null,
		input.proposal?.toolCallId ?? null,
		// Drafts start by themselves unless the user turns that off.
		input.draft ? 1 : 0,
		now,
		now
	);
	return getCodingConversation(db, input.conversationId)!;
}

/**
 * Turns a draft's auto-start on or off; false when it's no longer a draft.
 * Turning it on clears the error that stopped it, so it's tried afresh.
 */
export function setCodingDraftAutoStart(db: Db, conversationId: string, on: boolean): boolean {
	const clearError = on ? ', last_error = NULL' : '';
	return (
		db
			.prepare(
				`UPDATE coding_conversations SET auto_start = ?, updated_at = ?${clearError}
				 WHERE conversation_id = ? AND status = 'draft'`
			)
			.run(on ? 1 : 0, Date.now(), conversationId).changes > 0
	);
}

/** Drafts waiting to start by themselves, oldest first, with their owner. */
export function listAutoStartDrafts(
	db: Db
): { conversation_id: string; environment_id: string; user_id: string }[] {
	return db
		.prepare(
			`SELECT cc.conversation_id, cc.environment_id, c.user_id FROM coding_conversations cc
			 JOIN conversations c ON c.id = cc.conversation_id
			 WHERE cc.status = 'draft' AND cc.auto_start = 1 AND cc.environment_id IS NOT NULL
			   AND c.deleted_at IS NULL
			 ORDER BY cc.created_at`
		)
		.all() as { conversation_id: string; environment_id: string; user_id: string }[];
}

/**
 * Turns a draft into a task being started, with the project it resolved to.
 * Only the first caller succeeds, so a draft is started once.
 */
export function claimCodingDraft(
	db: Db,
	conversationId: string,
	project: { id: string; title: string }
): boolean {
	return (
		db
			.prepare(
				`UPDATE coding_conversations SET status = 'starting', project_id = ?, project_title = ?,
				   last_error = NULL, updated_at = ?
				 WHERE conversation_id = ? AND status = 'draft'`
			)
			.run(project.id, project.title, Date.now(), conversationId).changes > 0
	);
}

/** The (not deleted) tasks started from proposals in `conversationId`, with their titles. */
export function listProposedCodingTasks(
	db: Db,
	conversationId: string
): (CodingConversationRow & { title: string })[] {
	return db
		.prepare(
			`SELECT cc.*, c.title AS title FROM coding_conversations cc
			 JOIN conversations c ON c.id = cc.conversation_id
			 WHERE cc.proposed_in = ? AND c.deleted_at IS NULL
			 ORDER BY cc.created_at`
		)
		.all(conversationId) as (CodingConversationRow & { title: string })[];
}

/** Whether a task (deleted ones included) was already started from this proposal. */
export function hasProposedCodingTask(db: Db, proposal: CodingTaskProposalRef): boolean {
	return (
		db
			.prepare(
				'SELECT 1 FROM coding_conversations WHERE proposed_in = ? AND proposed_tool_call_id = ?'
			)
			.get(proposal.conversationId, proposal.toolCallId) !== undefined
	);
}

/**
 * Claims the "finished" notice for a proposed task: true only for the first
 * caller, so a task that finishes again (follow-up turns) is reported once.
 */
export function claimProposalReport(db: Db, conversationId: string): boolean {
	return (
		db
			.prepare(
				`UPDATE coding_conversations SET proposal_reported_at = ?
				 WHERE conversation_id = ? AND proposed_in IS NOT NULL AND proposal_reported_at IS NULL`
			)
			.run(Date.now(), conversationId).changes > 0
	);
}

export interface CodingConversationPatch {
	threadId?: string | null;
	providerInstanceId?: string;
	model?: string;
	effort?: CodingEffort | null;
	runtimeMode?: string;
	status?: CodingTaskStatus;
	branch?: string | null;
	prUrl?: string | null;
	prState?: CodingPullRequestState | null;
	pendingRequest?: CodingPendingRequest | null;
	lastSequence?: number;
	lastError?: string | null;
	remoteSettled?: boolean;
	remoteTitle?: string;
	remotePinned?: boolean;
	/** Snooze end in ms, 0 = not snoozed. */
	remoteSnoozedUntil?: number;
	remoteVisitedAt?: number;
	runStartedAt?: number | null;
	diff?: CodingDiffStat;
	context?: CodingContextUsage | null;
}

export function updateCodingConversation(
	db: Db,
	conversationId: string,
	patch: CodingConversationPatch
): CodingConversationRow | undefined {
	const sets: string[] = [];
	const values: unknown[] = [];
	const set = (column: string, value: unknown) => {
		sets.push(`${column} = ?`);
		values.push(value);
	};
	if (patch.threadId !== undefined) set('thread_id', patch.threadId);
	if (patch.providerInstanceId !== undefined) set('provider_instance_id', patch.providerInstanceId);
	if (patch.model !== undefined) set('model', patch.model);
	if (patch.effort !== undefined) {
		set('effort', patch.effort ? JSON.stringify(patch.effort) : null);
	}
	if (patch.runtimeMode !== undefined) set('runtime_mode', patch.runtimeMode);
	if (patch.status !== undefined) set('status', patch.status);
	if (patch.branch !== undefined) set('branch', patch.branch);
	if (patch.prUrl !== undefined) set('pr_url', patch.prUrl);
	if (patch.prState !== undefined) set('pr_state', patch.prState);
	if (patch.pendingRequest !== undefined) {
		set('pending_request', patch.pendingRequest ? JSON.stringify(patch.pendingRequest) : null);
	}
	if (patch.lastSequence !== undefined) set('last_sequence', patch.lastSequence);
	if (patch.lastError !== undefined) set('last_error', patch.lastError);
	if (patch.remoteSettled !== undefined) set('remote_settled', patch.remoteSettled ? 1 : 0);
	if (patch.remoteTitle !== undefined) set('remote_title', patch.remoteTitle);
	if (patch.remotePinned !== undefined) set('remote_pinned', patch.remotePinned ? 1 : 0);
	if (patch.remoteSnoozedUntil !== undefined) {
		set('remote_snoozed_until', patch.remoteSnoozedUntil);
	}
	if (patch.remoteVisitedAt !== undefined) set('remote_visited_at', patch.remoteVisitedAt);
	if (patch.runStartedAt !== undefined) set('run_started_at', patch.runStartedAt);
	if (patch.diff !== undefined) {
		set('diff_insertions', patch.diff.insertions);
		set('diff_deletions', patch.diff.deletions);
	}
	if (patch.context !== undefined) {
		set('context_tokens', patch.context?.tokens ?? null);
		set('context_length', patch.context?.length ?? null);
	}
	if (sets.length > 0) {
		set('updated_at', Date.now());
		db.prepare(`UPDATE coding_conversations SET ${sets.join(', ')} WHERE conversation_id = ?`).run(
			...values,
			conversationId
		);
	}
	return getCodingConversation(db, conversationId);
}

/** At most this many answers are kept per task (the oldest go first). */
const MAX_REQUEST_ANSWERS = 200;

/** What the user answered per request id, for showing the words in the timeline. */
export function getCodingRequestAnswers(db: Db, conversationId: string): Record<string, string> {
	const row = db
		.prepare('SELECT request_answers FROM coding_conversations WHERE conversation_id = ?')
		.get(conversationId) as { request_answers: string | null } | undefined;
	if (!row?.request_answers) return {};
	try {
		const parsed = JSON.parse(row.request_answers) as unknown;
		return parsed && typeof parsed === 'object' ? (parsed as Record<string, string>) : {};
	} catch {
		return {};
	}
}

/** Remembers the user's answer to a request (T3 only reports how it resolved). */
export function recordCodingRequestAnswer(
	db: Db,
	conversationId: string,
	requestId: string,
	answer: string
): void {
	const answers = { ...getCodingRequestAnswers(db, conversationId), [requestId]: answer };
	const kept = Object.entries(answers).slice(-MAX_REQUEST_ANSWERS);
	db.prepare('UPDATE coding_conversations SET request_answers = ? WHERE conversation_id = ?').run(
		JSON.stringify(Object.fromEntries(kept)),
		conversationId
	);
}

/** Tasks that may still produce output and should be followed after a restart. */
export function listLiveCodingConversations(
	db: Db
): (CodingConversationRow & { user_id: string })[] {
	return db
		.prepare(
			`SELECT cc.*, c.user_id AS user_id FROM coding_conversations cc
			 JOIN conversations c ON c.id = cc.conversation_id
			 WHERE c.deleted_at IS NULL AND cc.thread_id IS NOT NULL
			   AND cc.status IN ('starting', 'running', 'awaiting_input', 'waiting')`
		)
		.all() as (CodingConversationRow & { user_id: string })[];
}

/** Tasks on `environmentId` that have a remote thread (their metadata is synced). */
export function listThreadCodingConversations(
	db: Db,
	environmentId: string
): (CodingConversationRow & { user_id: string })[] {
	return db
		.prepare(
			`SELECT cc.*, c.user_id AS user_id FROM coding_conversations cc
			 JOIN conversations c ON c.id = cc.conversation_id
			 WHERE c.deleted_at IS NULL AND cc.thread_id IS NOT NULL AND cc.environment_id = ?`
		)
		.all(environmentId) as (CodingConversationRow & { user_id: string })[];
}

/**
 * `listThreadCodingConversations` narrowed to the given threads. Looked up by
 * thread (CROSS JOIN and `+` keep the planner off the per-environment and
 * per-user indexes), so a live update about one thread reads only its rows.
 */
export function listThreadCodingConversationsFor(
	db: Db,
	environmentId: string,
	threadIds: readonly string[]
): (CodingConversationRow & { user_id: string })[] {
	if (threadIds.length === 0) return [];
	return db
		.prepare(
			`SELECT cc.*, c.user_id AS user_id FROM coding_conversations cc
			 CROSS JOIN conversations c ON c.id = cc.conversation_id
			 WHERE cc.thread_id IN (SELECT value FROM json_each(?))
			   AND +cc.environment_id = ? AND c.deleted_at IS NULL`
		)
		.all(JSON.stringify(threadIds), environmentId) as (CodingConversationRow & {
		user_id: string;
	})[];
}

/** Which of `threadIds` are among `listKnownThreadIds(db, environmentId)`. */
export function knownThreadIdsAmong(
	db: Db,
	environmentId: string,
	threadIds: readonly string[]
): Set<string> {
	if (threadIds.length === 0) return new Set();
	const ids = JSON.stringify(threadIds);
	const rows = db
		.prepare(
			`SELECT cc.thread_id FROM coding_conversations cc
			 CROSS JOIN conversations c ON c.id = cc.conversation_id
			 WHERE cc.thread_id IN (SELECT value FROM json_each(?))
			   AND c.user_id = (SELECT user_id FROM coding_environments WHERE id = ?)
			 UNION SELECT thread_id FROM coding_dismissed_threads
			 WHERE environment_id = ? AND thread_id IN (SELECT value FROM json_each(?))`
		)
		.all(ids, environmentId, environmentId, ids) as { thread_id: string }[];
	return new Set(rows.map((r) => r.thread_id));
}

/**
 * Thread ids the owner of `environmentId` already has: linked to one of their
 * conversations (even a deleted one, or one on another of their environments,
 * e.g. the same T3 server added twice) or dismissed on this environment after
 * its conversation was purged.
 */
export function listKnownThreadIds(db: Db, environmentId: string): Set<string> {
	const rows = db
		.prepare(
			`SELECT cc.thread_id FROM coding_conversations cc
			 JOIN conversations c ON c.id = cc.conversation_id
			 WHERE cc.thread_id IS NOT NULL
			   AND c.user_id = (SELECT user_id FROM coding_environments WHERE id = ?)
			 UNION SELECT thread_id FROM coding_dismissed_threads WHERE environment_id = ?`
		)
		.all(environmentId, environmentId) as { thread_id: string }[];
	return new Set(rows.map((r) => r.thread_id));
}

/**
 * Thread ids linked to one of the owner of `environmentId`'s conversations
 * (deleted ones included: those come back by restoring them, not importing).
 */
export function listLinkedThreadIds(db: Db, environmentId: string): Set<string> {
	const rows = db
		.prepare(
			`SELECT cc.thread_id FROM coding_conversations cc
			 JOIN conversations c ON c.id = cc.conversation_id
			 WHERE cc.thread_id IS NOT NULL
			   AND c.user_id = (SELECT user_id FROM coding_environments WHERE id = ?)`
		)
		.all(environmentId) as { thread_id: string }[];
	return new Set(rows.map((r) => r.thread_id));
}

/** Threads of `environmentId` whose conversation was deleted from Chatty for good. */
export function listDismissedThreadIds(db: Db, environmentId: string): Set<string> {
	const rows = db
		.prepare('SELECT thread_id FROM coding_dismissed_threads WHERE environment_id = ?')
		.all(environmentId) as { thread_id: string }[];
	return new Set(rows.map((r) => r.thread_id));
}

/** Forgets that `threadIds` were dismissed on `environmentId` (they were imported again). */
export function undismissThreads(
	db: Db,
	environmentId: string,
	threadIds: readonly string[]
): void {
	const del = db.prepare(
		'DELETE FROM coding_dismissed_threads WHERE environment_id = ? AND thread_id = ?'
	);
	db.transaction(() => {
		for (const id of threadIds) del.run(environmentId, id);
	})();
}

/**
 * Links the owner's coding conversations whose environment was removed back to
 * `environmentId` when it serves their thread (the environment was added
 * again), instead of importing the thread once more. Returns their ids.
 */
export function relinkOrphanedThreads(
	db: Db,
	environmentId: string,
	threadIds: ReadonlySet<string>
): string[] {
	const orphans = db
		.prepare(
			`SELECT cc.conversation_id, cc.thread_id FROM coding_conversations cc
			 JOIN conversations c ON c.id = cc.conversation_id
			 WHERE cc.environment_id IS NULL AND cc.thread_id IS NOT NULL
			   AND c.user_id = (SELECT user_id FROM coding_environments WHERE id = ?)`
		)
		.all(environmentId) as { conversation_id: string; thread_id: string }[];
	const relinked = orphans.filter((o) => threadIds.has(o.thread_id)).map((o) => o.conversation_id);
	const update = db.prepare(
		'UPDATE coding_conversations SET environment_id = ?, updated_at = ? WHERE conversation_id = ?'
	);
	const now = Date.now();
	db.transaction(() => {
		for (const id of relinked) update.run(environmentId, now, id);
	})();
	return relinked;
}

export interface ImportCodingConversationInput extends Omit<
	CreateCodingConversationInput,
	'conversationId'
> {
	userId: string;
	threadId: string;
	title: string;
	status: CodingTaskStatus;
	branch: string | null;
	settled: boolean;
	pinned: boolean;
	/** The thread's `lastVisitedAt` (ms, 0 = never visited). */
	visitedAt: number;
	createdAt: number;
	updatedAt: number;
}

/**
 * Creates the conversation + task record for a thread that was started on the
 * T3 server itself. It starts out read as far as T3 has seen it (the thread
 * state sync takes it from there); the follower fills in the history.
 *
 * Returns null without creating anything when the thread is already linked to
 * one of the user's conversations (deleted ones included, as in
 * {@link listLinkedThreadIds}), e.g. by an import that ran meanwhile.
 */
export function importCodingConversation(
	db: Db,
	input: ImportCodingConversationInput
): string | null {
	return db.transaction(() => {
		const linked = db
			.prepare(
				`SELECT 1 FROM coding_conversations cc
				 JOIN conversations c ON c.id = cc.conversation_id
				 WHERE cc.thread_id = ? AND c.user_id = ? LIMIT 1`
			)
			.get(input.threadId, input.userId);
		if (linked) return null;
		const conversation = createConversation(db, input.userId, {
			kind: 'chat',
			title: input.title,
			// Coding chats run on a T3 machine and are never private.
			private: false
		});
		db.prepare(
			`UPDATE conversations
			 SET created_at = ?, updated_at = ?, last_read_at = ?, settled_at = ?, settled_reason = ?,
			     pinned = ?
			 WHERE id = ?`
		).run(
			input.createdAt,
			input.updatedAt,
			input.visitedAt,
			input.settled ? input.updatedAt : null,
			input.settled ? 'manual' : null,
			input.pinned ? 1 : 0,
			conversation.id
		);
		createCodingConversation(db, { ...input, conversationId: conversation.id });
		updateCodingConversation(db, conversation.id, {
			threadId: input.threadId,
			status: input.status,
			branch: input.branch,
			remoteSettled: input.settled,
			remoteTitle: input.title,
			remotePinned: input.pinned,
			remoteVisitedAt: input.visitedAt
		});
		return conversation.id;
	})();
}

/**
 * Number of open (not deleted or settled) coding conversations on
 * `environmentId` that have a remote thread.
 */
export function countThreadCodingConversations(db: Db, environmentId: string): number {
	const row = db
		.prepare(
			`SELECT COUNT(*) AS n FROM coding_conversations cc
			 JOIN conversations c ON c.id = cc.conversation_id
			 WHERE c.deleted_at IS NULL AND c.settled_at IS NULL
			   AND cc.thread_id IS NOT NULL AND cc.environment_id = ?`
		)
		.get(environmentId) as { n: number };
	return row.n;
}
