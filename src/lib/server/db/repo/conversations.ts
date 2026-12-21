import { randomUUID } from 'node:crypto';
import {
	isCodingPullRequestState,
	type CodingConversationSummary,
	type CodingTaskStatus
} from '$lib/coding-environments.js';
import type { HighlightSegment, SearchMatch } from '$lib/search-highlight.js';
import type { AgentRunStatus, ConversationOrigin } from '$lib/types.js';
import type { Db } from '../index.js';
import { inFlightChatChecks } from '../../privacy/in-flight.js';

export interface ConversationRow {
	id: string;
	user_id: string;
	kind: string;
	title: string;
	provider_id: string | null;
	model_id: string | null;
	system_prompt: string | null;
	memory_enabled: number;
	max_steps: number | null;
	temperature: number | null;
	max_tokens: number | null;
	pinned: number;
	/** 1: private; its data may only reach providers trusted with private data. */
	private: number;
	/** 1: made private by the automatic check (privacy/chat-check.ts), not by a person or a tool. */
	private_auto: number;
	/** Why the automatic check made it private; null otherwise. */
	private_reason: string | null;
	/** A person made an automatically marked chat public again: the check leaves it alone. */
	private_dismissed_at: number | null;
	agent_id: string | null;
	origin: string;
	last_read_at: number | null;
	settled_at: number | null;
	settled_reason: string | null;
	snoozed_at: number | null;
	snoozed_until: number | null;
	woke_at: number | null;
	created_at: number;
	updated_at: number;
	deleted_at: number | null;
	/** Set on a subagent's hidden conversation: the conversation that started it. */
	subagent_of: string | null;
	/** The parent's `run_subagent` tool call a subagent's conversation answers. */
	subagent_tool_call_id: string | null;
	/** How a subagent ended ('completed' | 'failed' | 'stopped'); null while it runs. */
	subagent_status: string | null;
	subagent_error: string | null;
	subagent_ended_at: number | null;
	/** Present only on queries that join `coding_conversations` (see SIDEBAR_SELECT). */
	coding_project_title?: string | null;
	coding_status?: string | null;
	coding_run_started_at?: number | null;
	coding_diff_insertions?: number | null;
	coding_diff_deletions?: number | null;
	coding_pr_url?: string | null;
	coding_pr_state?: string | null;
	/** Present only on queries that join the latest agent run (see SIDEBAR_SELECT). */
	agent_run_id?: string | null;
	agent_run_status?: string | null;
	/** Present only on queries that select HAS_BOARD_COLUMN (getConversation, sidebar, search). */
	has_board?: number | null;
	/** Present only on the sidebar's list queries (see SIDEBAR_LIST_SELECT). */
	preview?: string | null;
}

export interface Conversation {
	id: string;
	kind: 'chat' | 'agent-run' | 'research';
	title: string;
	providerId: string | null;
	modelId: string | null;
	systemPrompt: string | null;
	memoryEnabled: boolean;
	maxSteps: number | null;
	temperature: number | null;
	maxTokens: number | null;
	pinned: boolean;
	/** Private: may only use providers trusted with private data. */
	private: boolean;
	/** Why Chatty made the chat private on its own (automatic check); null otherwise. */
	privateReason: string | null;
	agentId: string | null;
	origin: ConversationOrigin;
	agentRun: { id: string; status: AgentRunStatus } | null;
	settledAt: number | null;
	settledReason: SettledReason | null;
	/** Hidden from the active list until then (ms); null when not snoozed. */
	snoozedUntil: number | null;
	/** When a snooze last ended; the list sorts it like activity then. */
	wokeAt: number | null;
	/** Set when the conversation is a coding task run on a T3 Code server. */
	coding: ConversationCodingSummary | null;
	/** The conversation has a canvas; false on rows read without HAS_BOARD_COLUMN. */
	hasBoard: boolean;
	/** The newest message's text as one plain line; only on the sidebar's lists. */
	preview?: string | null;
	createdAt: number;
	updatedAt: number;
}

export type ConversationCodingSummary = CodingConversationSummary;

export type SettledReason = 'manual' | 'auto';

export function toPublic(row: ConversationRow): Conversation {
	return {
		id: row.id,
		kind: row.kind as Conversation['kind'],
		title: row.title,
		providerId: row.provider_id,
		modelId: row.model_id,
		systemPrompt: row.system_prompt,
		memoryEnabled: row.memory_enabled === 1,
		maxSteps: row.max_steps,
		temperature: row.temperature,
		maxTokens: row.max_tokens,
		pinned: row.pinned === 1,
		private: row.private === 1,
		privateReason: row.private === 1 ? (row.private_reason ?? null) : null,
		agentId: row.agent_id,
		origin: row.origin === 'dispatch' ? 'dispatch' : 'user',
		agentRun:
			row.agent_run_id && row.agent_run_status
				? { id: row.agent_run_id, status: row.agent_run_status as AgentRunStatus }
				: null,
		settledAt: row.settled_at,
		settledReason: row.settled_reason as SettledReason | null,
		snoozedUntil: row.snoozed_until,
		wokeAt: row.woke_at,
		coding: row.coding_status
			? {
					projectTitle: row.coding_project_title ?? '',
					status: row.coding_status as CodingTaskStatus,
					runStartedAt: row.coding_run_started_at ?? null,
					diff:
						row.coding_diff_insertions == null || row.coding_diff_deletions == null
							? null
							: { insertions: row.coding_diff_insertions, deletions: row.coding_diff_deletions },
					pullRequest: row.coding_pr_url
						? {
								state: isCodingPullRequestState(row.coding_pr_state) ? row.coding_pr_state : null
							}
						: null
				}
			: null,
		hasBoard: row.has_board === 1,
		...(row.preview !== undefined && { preview: previewText(row.preview) }),
		createdAt: row.created_at,
		updatedAt: row.updated_at
	};
}

export const CONVERSATIONS_PAGE_SIZE = 50;

/** How much of a message the preview reads: plenty for one line, after markdown is stripped. */
const PREVIEW_SCAN_CHARS = 240;
/** The longest preview sent to the sidebar, which truncates it to its width anyway. */
const PREVIEW_MAX_CHARS = 160;

/** A message's text as one plain line: links keep their words, markdown marks go. */
export function previewText(text: string | null | undefined): string | null {
	if (!text) return null;
	const plain = text
		.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
		.replace(/[*`#>|~]+/g, ' ')
		.replace(/\s+/g, ' ')
		.trim();
	return plain ? plain.slice(0, PREVIEW_MAX_CHARS) : null;
}

/** Conversation columns plus the coding-task summary the sidebar shows. */
const CODING_SUMMARY_COLUMNS = `cc.project_title AS coding_project_title, cc.status AS coding_status,
	cc.run_started_at AS coding_run_started_at, cc.diff_insertions AS coding_diff_insertions,
	cc.diff_deletions AS coding_diff_deletions, cc.pr_url AS coding_pr_url, cc.pr_state AS coding_pr_state`;

/** The conversation's latest agent run (sidebar "needs you" state, run links). */
const AGENT_RUN_COLUMNS = `(SELECT r.id FROM agent_runs r WHERE r.conversation_id = c.id
		ORDER BY r.started_at DESC LIMIT 1) AS agent_run_id,
	(SELECT r.status FROM agent_runs r WHERE r.conversation_id = c.id
		ORDER BY r.started_at DESC LIMIT 1) AS agent_run_status`;

/** Whether the conversation has a canvas: one lookup on the unique boards.conversation_id index. */
const HAS_BOARD_COLUMN = `EXISTS (SELECT 1 FROM boards b WHERE b.conversation_id = c.id) AS has_board`;

const SIDEBAR_COLUMNS = `c.*, ${CODING_SUMMARY_COLUMNS}, ${AGENT_RUN_COLUMNS}, ${HAS_BOARD_COLUMN}`;
const SIDEBAR_FROM = `FROM conversations c
	LEFT JOIN coding_conversations cc ON cc.conversation_id = c.id`;
const SIDEBAR_SELECT = `SELECT ${SIDEBAR_COLUMNS} ${SIDEBAR_FROM}`;

/**
 * The start of the newest message with text: the second line of a sidebar row.
 * Walks idx_messages_conversation backwards, so it stops at the first match.
 */
const PREVIEW_COLUMN = `(SELECT substr(m.content_text, 1, ${PREVIEW_SCAN_CHARS}) FROM messages m
		WHERE m.conversation_id = c.id AND m.role != 'system' AND m.content_text != ''
		ORDER BY m.created_at DESC LIMIT 1) AS preview`;

/** The sidebar's lists: the sidebar columns plus each row's preview. */
const SIDEBAR_LIST_SELECT = `SELECT ${SIDEBAR_COLUMNS}, ${PREVIEW_COLUMN} ${SIDEBAR_FROM}`;

/**
 * A snooze still hides the chat (bind `now`). A coding task that waits for an
 * answer shows anyway, as a pending question breaks through a snooze on T3.
 * Needs the `cc` join.
 */
const SNOOZED_WHERE = `(c.snoozed_until IS NOT NULL AND c.snoozed_until > ?
	AND (cc.status IS NULL OR cc.status != 'awaiting_input'))`;

/** Newest activity first, where a snooze ending counts as activity. */
const ACTIVITY_ORDER = `MAX(c.updated_at, COALESCE(c.woke_at, 0)) DESC`;

/** Active chats: neither settled nor snoozed. */
export function listConversations(
	db: Db,
	userId: string,
	opts: { offset?: number; limit?: number; now?: number } = {}
): ConversationRow[] {
	const limit = opts.limit ?? CONVERSATIONS_PAGE_SIZE;
	const offset = opts.offset ?? 0;
	return db
		.prepare(
			`${SIDEBAR_LIST_SELECT}
			 WHERE c.user_id = ? AND c.kind = 'chat' AND c.deleted_at IS NULL AND c.settled_at IS NULL
			   AND NOT ${SNOOZED_WHERE}
			 ORDER BY c.pinned DESC, ${ACTIVITY_ORDER}
			 LIMIT ? OFFSET ?`
		)
		.all(userId, opts.now ?? Date.now(), limit, offset) as ConversationRow[];
}

/** Chats a snooze still hides, the soonest to wake first. */
export function listSnoozedConversations(
	db: Db,
	userId: string,
	opts: { limit?: number; now?: number } = {}
): ConversationRow[] {
	return db
		.prepare(
			`${SIDEBAR_LIST_SELECT}
			 WHERE c.user_id = ? AND c.kind = 'chat' AND c.deleted_at IS NULL AND c.settled_at IS NULL
			   AND ${SNOOZED_WHERE}
			 ORDER BY c.snoozed_until ASC
			 LIMIT ?`
		)
		.all(userId, opts.now ?? Date.now(), opts.limit ?? 200) as ConversationRow[];
}

export function listSettledConversations(
	db: Db,
	userId: string,
	opts: { offset?: number; limit?: number } = {}
): ConversationRow[] {
	const limit = opts.limit ?? CONVERSATIONS_PAGE_SIZE;
	const offset = opts.offset ?? 0;
	return db
		.prepare(
			`${SIDEBAR_LIST_SELECT}
			 WHERE c.user_id = ? AND c.kind = 'chat' AND c.deleted_at IS NULL AND c.settled_at IS NOT NULL
			 ORDER BY c.settled_at DESC, c.updated_at DESC
			 LIMIT ? OFFSET ?`
		)
		.all(userId, limit, offset) as ConversationRow[];
}

export function countSettledConversations(db: Db, userId: string): number {
	return (
		db
			.prepare(
				`SELECT COUNT(*) AS n FROM conversations
				 WHERE user_id = ? AND kind = 'chat' AND deleted_at IS NULL AND settled_at IS NOT NULL`
			)
			.get(userId) as { n: number }
	).n;
}

/**
 * Which conversations a search may see by their private flag: callers that
 * hand results to a model pick `public` unless the turn may see private data.
 */
export type PrivateScope = 'all' | 'public' | 'private';

function privateClause(scope: PrivateScope): string {
	if (scope === 'all') return '';
	if (scope === 'private') return 'AND c.private = 1';
	// A chat whose privacy check is still running may turn out private: not public yet.
	const checking = inFlightChatChecks();
	if (checking.length === 0) return 'AND c.private = 0';
	const ids = JSON.stringify(checking).replace(/'/g, "''");
	return `AND c.private = 0 AND c.id NOT IN (SELECT value FROM json_each('${ids}'))`;
}

/**
 * Chats updated since `since`. `excludeDispatched` leaves out chats Chatty
 * started for agent runs: their content is the agent's, not the user's (memory
 * extraction lists recent chats this way). `includePrivate: false` leaves out
 * private chats.
 */
export function listConversationsSince(
	db: Db,
	userId: string,
	since: number,
	opts: { excludeDispatched?: boolean; includePrivate: boolean; privateOnly?: boolean }
): ConversationRow[] {
	const dispatched = opts.excludeDispatched ? `AND c.origin != 'dispatch'` : '';
	const scope: PrivateScope = opts.privateOnly ? 'private' : opts.includePrivate ? 'all' : 'public';
	return db
		.prepare(
			`${SIDEBAR_SELECT}
			 WHERE c.user_id = ? AND c.kind = 'chat' AND c.deleted_at IS NULL AND c.updated_at >= ?
			   ${dispatched} ${privateClause(scope)}
			 ORDER BY c.updated_at DESC`
		)
		.all(userId, since) as ConversationRow[];
}

/**
 * Whether the user has any private chat. Deliberately ignores what was
 * searched for, so the "private results hidden" note it gates can't be used
 * to probe private chats' content.
 */
export function hasPrivateConversations(db: Db, userId: string): boolean {
	return (
		db
			.prepare(
				`SELECT 1 FROM conversations
				 WHERE user_id = ? AND kind = 'chat' AND deleted_at IS NULL AND private = 1
				 LIMIT 1`
			)
			.get(userId) !== undefined
	);
}

/** One conversation with the coding-task and agent-run summary the sidebar shows. */
export function getSidebarConversation(
	db: Db,
	userId: string,
	id: string
): ConversationRow | undefined {
	return db
		.prepare(`${SIDEBAR_SELECT} WHERE c.id = ? AND c.user_id = ? AND c.deleted_at IS NULL`)
		.get(id, userId) as ConversationRow | undefined;
}

export function getConversation(db: Db, userId: string, id: string): ConversationRow | undefined {
	return db
		.prepare(
			`SELECT c.*, ${HAS_BOARD_COLUMN} FROM conversations c
			 WHERE c.id = ? AND c.user_id = ? AND c.deleted_at IS NULL`
		)
		.get(id, userId) as ConversationRow | undefined;
}

export interface CreateConversationInput {
	providerId?: string | null;
	modelId?: string | null;
	kind?: 'chat' | 'agent-run' | 'research';
	title?: string;
	agentId?: string | null;
	/** Snapshot of an agent's prompt (dispatched runs); null uses the default prompt. */
	systemPrompt?: string | null;
	maxSteps?: number | null;
	origin?: ConversationOrigin;
	/** Defaults to on (the column's default). */
	memoryEnabled?: boolean;
	/** For a subagent's conversation: the conversation that started it. */
	subagentOf?: string | null;
	subagentToolCallId?: string | null;
	/**
	 * Private (only trusted providers may see it). Every production caller sets
	 * this on purpose; a test checks that (privacy/static-guard.spec.ts).
	 */
	private?: boolean;
}

export function createConversation(
	db: Db,
	userId: string,
	input: CreateConversationInput = {}
): ConversationRow {
	const id = randomUUID();
	const now = Date.now();
	db.prepare(
		`INSERT INTO conversations (id, user_id, kind, title, provider_id, model_id, agent_id,
		 system_prompt, max_steps, origin, memory_enabled, subagent_of, subagent_tool_call_id,
		 private, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
	).run(
		id,
		userId,
		input.kind ?? 'chat',
		input.title ?? '',
		input.providerId ?? null,
		input.modelId ?? null,
		input.agentId ?? null,
		input.systemPrompt ?? null,
		input.maxSteps ?? null,
		input.origin ?? 'user',
		input.memoryEnabled === false ? 0 : 1,
		input.subagentOf ?? null,
		input.subagentToolCallId ?? null,
		input.private ? 1 : 0,
		now,
		now
	);
	return db.prepare('SELECT * FROM conversations WHERE id = ?').get(id) as ConversationRow;
}

export interface UpdateConversationInput {
	title?: string;
	providerId?: string | null;
	modelId?: string | null;
	systemPrompt?: string | null;
	memoryEnabled?: boolean;
	maxSteps?: number | null;
	temperature?: number | null;
	maxTokens?: number | null;
	agentId?: string | null;
}

export function updateConversation(
	db: Db,
	userId: string,
	id: string,
	patch: UpdateConversationInput
): ConversationRow | undefined {
	const existing = getConversation(db, userId, id);
	if (!existing) return undefined;
	db.prepare(
		`UPDATE conversations SET title = ?, provider_id = ?, model_id = ?,
		 system_prompt = ?, memory_enabled = ?, max_steps = ?, temperature = ?, max_tokens = ?, agent_id = ?
		 WHERE id = ?`
	).run(
		patch.title ?? existing.title,
		patch.providerId !== undefined ? patch.providerId : existing.provider_id,
		patch.modelId !== undefined ? patch.modelId : existing.model_id,
		patch.systemPrompt !== undefined ? patch.systemPrompt : existing.system_prompt,
		patch.memoryEnabled !== undefined ? (patch.memoryEnabled ? 1 : 0) : existing.memory_enabled,
		patch.maxSteps !== undefined ? patch.maxSteps : existing.max_steps,
		patch.temperature !== undefined ? patch.temperature : existing.temperature,
		patch.maxTokens !== undefined ? patch.maxTokens : existing.max_tokens,
		patch.agentId !== undefined ? patch.agentId : existing.agent_id,
		id
	);
	return getConversation(db, userId, id);
}

export function touchConversation(db: Db, id: string): void {
	db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ?').run(Date.now(), id);
}

/** Sets the title without counting as activity, so a generated title doesn't reorder the sidebar. */
export function setConversationTitle(db: Db, id: string, title: string): void {
	db.prepare('UPDATE conversations SET title = ? WHERE id = ?').run(title, id);
}

/**
 * Marks a conversation private or public. Without the activity bump, like a
 * title. Returns whether the flag changed.
 */
/**
 * Sets the private flag by hand or through a tool (the automatic chat check
 * has its own guarded write, privacy/chat-check.ts). Making an automatically
 * marked chat public dismisses the check for it; making a chat private this
 * way clears that dismissal. Either way the chat is no longer "marked
 * automatically".
 */
export function setConversationPrivate(db: Db, id: string, value: boolean): boolean {
	return (
		db
			.prepare(
				`UPDATE conversations SET private = ?,
				   private_dismissed_at = CASE WHEN ? = 1 THEN NULL
				     WHEN private_auto = 1 THEN ? ELSE private_dismissed_at END,
				   private_auto = 0, private_reason = NULL
				 WHERE id = ? AND private != ?`
			)
			.run(value ? 1 : 0, value ? 1 : 0, Date.now(), id, value ? 1 : 0).changes > 0
	);
}

export function softDeleteConversation(db: Db, userId: string, id: string): boolean {
	return (
		db
			.prepare(
				'UPDATE conversations SET deleted_at = ? WHERE id = ? AND user_id = ? AND deleted_at IS NULL'
			)
			.run(Date.now(), id, userId).changes > 0
	);
}

export function listSoftDeletedBefore(db: Db, cutoffMs: number): string[] {
	return (
		db
			.prepare('SELECT id FROM conversations WHERE deleted_at IS NOT NULL AND deleted_at < ?')
			.all(cutoffMs) as { id: string }[]
	).map((r) => r.id);
}

export function purgeConversation(db: Db, id: string): void {
	// Attachments linked to messages, plus any orphaned uploads still pointing at
	// this conversation's workspace (path prefix "<id>/").
	db.prepare(
		`DELETE FROM attachments
		 WHERE message_id IN (SELECT id FROM messages WHERE conversation_id = ?)
		    OR path LIKE ?`
	).run(id, `${id}/%`);
	db.prepare('DELETE FROM messages WHERE conversation_id = ?').run(id);
	db.prepare('DELETE FROM conversations WHERE id = ?').run(id);
}

export function togglePin(db: Db, userId: string, id: string): ConversationRow | undefined {
	const existing = getConversation(db, userId, id);
	if (!existing) return undefined;
	setConversationPinned(db, userId, id, existing.pinned !== 1);
	return getConversation(db, userId, id);
}

/** Pinning ends a snooze: a pinned chat is one you keep in view. */
export function setConversationPinned(db: Db, userId: string, id: string, pinned: boolean): void {
	const unsnooze = pinned ? ', snoozed_at = NULL, snoozed_until = NULL' : '';
	db.prepare(`UPDATE conversations SET pinned = ?${unsnooze} WHERE id = ? AND user_id = ?`).run(
		pinned ? 1 : 0,
		id,
		userId
	);
}

/**
 * Hides a conversation from the active list until `until` (ms). Snoozing
 * unpins it (pinned chats stay in view); settled conversations can't be snoozed.
 */
export function snoozeConversation(
	db: Db,
	userId: string,
	id: string,
	until: number,
	now = Date.now()
): ConversationRow | undefined {
	db.prepare(
		`UPDATE conversations SET snoozed_at = ?, snoozed_until = ?, pinned = 0
		 WHERE id = ? AND user_id = ? AND deleted_at IS NULL AND settled_at IS NULL`
	).run(now, until, id, userId);
	return getConversation(db, userId, id);
}

/**
 * Ends a conversation's snooze early. It comes back as if it had just woken,
 * so it sorts to the top. Returns whether it was snoozed.
 */
export function unsnoozeConversation(
	db: Db,
	userId: string,
	id: string,
	now = Date.now()
): boolean {
	return (
		db
			.prepare(
				`UPDATE conversations SET snoozed_at = NULL, snoozed_until = NULL, woke_at = ?
				 WHERE id = ? AND user_id = ? AND snoozed_until IS NOT NULL`
			)
			.run(now, id, userId).changes > 0
	);
}

/**
 * Ends every snooze that is due (at `now` or earlier), stamping `woke_at` with
 * the time it was due. Returns the woken ids per user.
 */
export function wakeDueSnoozes(db: Db, now = Date.now()): Map<string, string[]> {
	const due = db
		.prepare(
			`SELECT id, user_id, snoozed_until FROM conversations
			 WHERE snoozed_until IS NOT NULL AND snoozed_until <= ?`
		)
		.all(now) as { id: string; user_id: string; snoozed_until: number }[];
	const wake = db.prepare(
		`UPDATE conversations SET snoozed_at = NULL, snoozed_until = NULL, woke_at = ?
		 WHERE id = ? AND snoozed_until = ?`
	);
	const byUser = new Map<string, string[]>();
	db.transaction(() => {
		for (const c of due) {
			if (wake.run(c.snoozed_until, c.id, c.snoozed_until).changes === 0) continue;
			byUser.set(c.user_id, [...(byUser.get(c.user_id) ?? []), c.id]);
		}
	})();
	return byUser;
}

/** Hides a conversation from the default sidebar list. Settling also unpins and unsnoozes. */
export function settleConversation(
	db: Db,
	userId: string,
	id: string,
	reason: SettledReason = 'manual'
): ConversationRow | undefined {
	db.prepare(
		`UPDATE conversations SET settled_at = ?, settled_reason = ?, pinned = 0,
		 snoozed_at = NULL, snoozed_until = NULL
		 WHERE id = ? AND user_id = ? AND deleted_at IS NULL`
	).run(Date.now(), reason, id, userId);
	return getConversation(db, userId, id);
}

/**
 * Brings a conversation back to the active list. Counts as a look so that it
 * isn't immediately auto-settled again.
 */
export function unsettleConversation(
	db: Db,
	userId: string,
	id: string
): ConversationRow | undefined {
	db.prepare(
		`UPDATE conversations SET settled_at = NULL, settled_reason = NULL, last_read_at = ?
		 WHERE id = ? AND user_id = ? AND deleted_at IS NULL`
	).run(Date.now(), id, userId);
	return getConversation(db, userId, id);
}

/**
 * Settles non-pinned, non-snoozed chats nobody has looked at since `cutoffMs`
 * (last look = latest of read, update, creation and wake time). Returns the
 * settled ids per user.
 */
export function autoSettleConversations(
	db: Db,
	opts: { cutoffMs: number; excludeIds?: Iterable<string>; now?: number }
): Map<string, string[]> {
	const exclude = new Set(opts.excludeIds ?? []);
	const candidates = db
		.prepare(
			`SELECT id, user_id FROM conversations
			 WHERE kind = 'chat' AND deleted_at IS NULL AND settled_at IS NULL AND pinned = 0
			   AND snoozed_until IS NULL
			   AND MAX(COALESCE(last_read_at, 0), updated_at, created_at, COALESCE(woke_at, 0)) < ?`
		)
		.all(opts.cutoffMs) as { id: string; user_id: string }[];
	const settle = db.prepare(
		`UPDATE conversations SET settled_at = ?, settled_reason = 'auto'
		 WHERE id = ? AND settled_at IS NULL`
	);
	const now = opts.now ?? Date.now();
	const byUser = new Map<string, string[]>();
	db.transaction(() => {
		for (const c of candidates) {
			if (exclude.has(c.id)) continue;
			if (settle.run(now, c.id).changes === 0) continue;
			const ids = byUser.get(c.user_id) ?? [];
			ids.push(c.id);
			byUser.set(c.user_id, ids);
		}
	})();
	return byUser;
}

export function markConversationRead(db: Db, userId: string, id: string): void {
	db.prepare('UPDATE conversations SET last_read_at = ? WHERE id = ? AND user_id = ?').run(
		Date.now(),
		id,
		userId
	);
}

/** Sets when the user last looked at the conversation (may move it backwards, i.e. mark unread). */
export function setConversationReadAt(db: Db, userId: string, id: string, readAt: number): void {
	db.prepare('UPDATE conversations SET last_read_at = ? WHERE id = ? AND user_id = ?').run(
		readAt,
		id,
		userId
	);
}

/** Creation time of the conversation's newest assistant message, or null if there is none. */
export function latestAssistantMessageAt(db: Db, id: string): number | null {
	const row = db
		.prepare(
			`SELECT MAX(created_at) AS at FROM messages WHERE conversation_id = ? AND role = 'assistant'`
		)
		.get(id) as { at: number | null } | undefined;
	return row?.at ?? null;
}

export function listUnreadChatIds(db: Db, userId: string): string[] {
	return (
		db
			.prepare(
				`SELECT c.id FROM conversations c
				 WHERE c.user_id = ? AND c.kind = 'chat' AND c.deleted_at IS NULL
				   AND EXISTS (
				     SELECT 1 FROM messages m
				     WHERE m.conversation_id = c.id AND m.role = 'assistant'
				       AND m.created_at > COALESCE(c.last_read_at, 0)
				   )`
			)
			.all(userId) as { id: string }[]
	).map((row) => row.id);
}

/**
 * Unread chats whose newest reply failed (e.g. the provider rejected the request), so the
 * sidebar can say "Failed" rather than announce a new reply that never came.
 */
export function listFailedUnreadChatIds(db: Db, userId: string): string[] {
	return (
		db
			.prepare(
				`SELECT c.id FROM conversations c
				 WHERE c.user_id = ? AND c.kind = 'chat' AND c.deleted_at IS NULL
				   AND (
				     SELECT m.status FROM messages m
				     WHERE m.conversation_id = c.id AND m.role = 'assistant'
				       AND m.created_at > COALESCE(c.last_read_at, 0)
				     ORDER BY m.created_at DESC LIMIT 1
				   ) = 'failed'`
			)
			.all(userId) as { id: string }[]
	).map((row) => row.id);
}

export const SEARCH_PAGE_SIZE = 50;
export const MAX_SEARCH_PAGE_SIZE = 200;

/** Escapes LIKE wildcards so user input matches literally (pair with `ESCAPE '!'`). */
export function escapeLike(value: string): string {
	return value.replace(/[!%_]/g, (ch) => `!${ch}`);
}

/**
 * Builds an FTS5 query that can't be a syntax error: only the word characters
 * the unicode61 tokenizer indexes are kept, each term is quoted (so operators
 * like AND/NEAR/column filters are plain words) and prefix-matched, and all
 * terms must match. Null when nothing searchable is left.
 */
export function toFtsQuery(query: string): string | null {
	const terms = query.match(/[\p{L}\p{N}\p{M}_]+/gu) ?? [];
	if (terms.length === 0) return null;
	return terms.map((term) => `"${term}"*`).join(' AND ');
}

export function searchConversations(
	db: Db,
	userId: string,
	query: string,
	options: { limit?: number; offset?: number; scope?: PrivateScope } = {}
): ConversationRow[] {
	const trimmed = query.trim();
	if (!trimmed) return [];
	const limit = Math.min(
		MAX_SEARCH_PAGE_SIZE,
		Math.max(1, Math.floor(options.limit ?? SEARCH_PAGE_SIZE))
	);
	const offset = Math.max(0, Math.floor(options.offset ?? 0));
	const like = `%${escapeLike(trimmed)}%`;
	const ftsQuery = toFtsQuery(trimmed);
	const params: unknown[] = ftsQuery
		? [ftsQuery, userId, userId, like, like]
		: [userId, like, like];
	params.push(limit, offset);
	return db
		.prepare(searchConversationsSql(ftsQuery !== null, options.scope))
		.all(...params) as ConversationRow[];
}

const SNIPPET_OPEN = '\u0001';
const SNIPPET_CLOSE = '\u0002';
/** About how many words a result's snippet shows around the match. */
const SNIPPET_TOKENS = 16;

/**
 * Why each of these conversations matched in its messages, for the sidebar's
 * search results: how many messages matched, and a snippet of the latest one
 * with the matched words marked. Conversations that matched only by title are
 * left out. Like the search, it skips system messages; unlike it, it doesn't
 * walk the shown version, so the count may include other branches.
 */
export function searchMatches(
	db: Db,
	conversationIds: string[],
	query: string
): Map<string, SearchMatch> {
	const ftsQuery = toFtsQuery(query.trim());
	const result = new Map<string, SearchMatch>();
	if (!ftsQuery || conversationIds.length === 0) return result;
	const marks = conversationIds.map(() => '?').join(', ');
	const counts = db
		.prepare(
			`SELECT m.conversation_id AS id, count(*) AS n, max(f.rowid) AS last
			 FROM messages_fts f CROSS JOIN messages m ON m.rowid = f.rowid
			 WHERE messages_fts MATCH ? AND m.conversation_id IN (${marks}) AND m.role != 'system'
			 GROUP BY m.conversation_id`
		)
		.all(ftsQuery, ...conversationIds) as { id: string; n: number; last: number }[];
	if (counts.length === 0) return result;
	const snippets = db
		.prepare(
			`SELECT f.rowid AS rowid, m.role AS role,
			   snippet(messages_fts, 1, char(1), char(2), '…', ${SNIPPET_TOKENS}) AS text
			 FROM messages_fts f CROSS JOIN messages m ON m.rowid = f.rowid
			 WHERE messages_fts MATCH ? AND f.rowid IN (${counts.map(() => '?').join(', ')})`
		)
		.all(ftsQuery, ...counts.map((c) => c.last)) as { rowid: number; role: string; text: string }[];
	const byRowid = new Map(snippets.map((s) => [s.rowid, s]));
	for (const { id, n, last } of counts) {
		const snippet = byRowid.get(last);
		if (!snippet) continue;
		result.set(id, { role: snippet.role, count: n, snippet: parseSnippet(snippet.text) });
	}
	return result;
}

/** Splits FTS snippet text at its match marks, folding line breaks into spaces. */
function parseSnippet(text: string): HighlightSegment[] {
	const segments: HighlightSegment[] = [];
	const flat = text.replace(/\s+/g, ' ').trim();
	let hit = false;
	for (const part of flat.split(new RegExp(`([${SNIPPET_OPEN}${SNIPPET_CLOSE}])`))) {
		if (part === SNIPPET_OPEN) hit = true;
		else if (part === SNIPPET_CLOSE) hit = false;
		else if (part) segments.push({ text: part, hit });
	}
	return segments;
}

/** How many matching conversations relevance ranking considers before it sorts. */
const RANKED_CANDIDATES = 1000;
const MAX_RANKED_TERMS = 12;

function searchTerms(query: string): string[] {
	const terms = (query.match(/[\p{L}\p{N}\p{M}_]+/gu) ?? []).map((t) => foldWord(t));
	return [...new Set(terms)].slice(0, MAX_RANKED_TERMS);
}

function foldWord(word: string): string {
	return word.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

/** Whether a title word stands for a query term: a prefix either way, ignoring short stubs. */
function titleWordMatches(word: string, term: string): boolean {
	return word.startsWith(term) || (word.length >= 4 && term.startsWith(word));
}

/** The conversations a ranked search considers, before scoring. */
function rankedCandidates(
	db: Db,
	userId: string,
	query: string,
	terms: string[],
	scope: PrivateScope
): Map<string, ConversationRow> {
	const ftsAny = terms.map((t) => `"${t}"*`).join(' OR ');
	const like = `%${escapeLike(query.trim())}%`;
	const byId = new Map<string, ConversationRow>();
	const add = (rows: ConversationRow[]) => {
		for (const row of rows) if (!byId.has(row.id)) byId.set(row.id, row);
	};
	add(
		db
			.prepare(searchConversationsSql(true, scope))
			.all(ftsAny, userId, userId, like, like, RANKED_CANDIDATES, 0) as ConversationRow[]
	);
	for (const term of terms) {
		const termLike = `%${escapeLike(term)}%`;
		add(
			db
				.prepare(searchConversationsSql(false, scope))
				.all(userId, termLike, termLike, RANKED_CANDIDATES, 0) as ConversationRow[]
		);
	}
	return byId;
}

/**
 * Searches conversations by relevance, for callers that rank rather than
 * filter (the model's chat search). Any word may match, and words may sit in
 * different messages of a chat. A chat scores the summed rarity (IDF) of the
 * words it covers in its messages or title, plus a bonus for words in its
 * title; pin and recency only break ties. Coverage counts every message, not
 * only the shown version: membership still comes from the version-aware
 * search, so this only shifts the order.
 *
 * `includePrivate: false` leaves private chats out in SQL, before any limit.
 */
export function searchConversationsRanked(
	db: Db,
	userId: string,
	query: string,
	/** `privateOnly`: only private chats (a memory run's private pass). */
	options: { limit?: number; includePrivate: boolean; privateOnly?: boolean }
): ConversationRow[] {
	const scope: PrivateScope = options.privateOnly
		? 'private'
		: options.includePrivate
			? 'all'
			: 'public';
	const terms = searchTerms(query);
	if (terms.length === 0) {
		return searchConversations(db, userId, query, { limit: options.limit, scope });
	}
	const limit = Math.min(
		MAX_SEARCH_PAGE_SIZE,
		Math.max(1, Math.floor(options.limit ?? SEARCH_PAGE_SIZE))
	);

	const byId = rankedCandidates(db, userId, query, terms, scope);
	if (byId.size === 0) return [];

	const total = Math.max(1, countConversations(db));
	const inMessages = terms.map((term) => {
		const ids = db
			.prepare('SELECT DISTINCT conversation_id AS id FROM messages_fts WHERE messages_fts MATCH ?')
			.all(`"${term}"*`) as { id: string }[];
		return new Set(ids.map((r) => r.id));
	});
	const idf = inMessages.map((ids) => Math.log(1 + total / (1 + ids.size)));

	const scored = [...byId.values()].map((row) => {
		const titleWords = searchTerms(`${row.title ?? ''} ${row.coding_project_title ?? ''}`);
		let score = 0;
		terms.forEach((term, i) => {
			const inTitle = titleWords.some((w) => titleWordMatches(w, term));
			if (inTitle || inMessages[i].has(row.id)) score += idf[i];
			if (inTitle) score += idf[i] / 2;
		});
		return { row, score, activity: Math.max(row.updated_at, row.woke_at ?? 0) };
	});
	scored.sort(
		(a, b) => b.score - a.score || b.row.pinned - a.row.pinned || b.activity - a.activity
	);
	return scored.slice(0, limit).map((s) => s.row);
}

/**
 * The search statement. Message text counts only on the version a conversation
 * shows: FTS runs once (an uncorrelated lookup, one index probe per term), then
 * only the conversations it hit have their active path walked (from
 * `active_leaf_id` up `parent_id`), and a hit must lie on it. A conversation
 * without a leaf pointer keeps matching any of its messages.
 *
 * Parameters: with FTS `[ftsQuery, userId, userId, like, like, limit, offset]`,
 * without `[userId, like, like, limit, offset]`. Exported for query-plan tests.
 */
export function searchConversationsSql(withFts: boolean, scope: PrivateScope = 'all'): string {
	const cte = withFts
		? `WITH RECURSIVE
			 hits(id, conversation_id) AS MATERIALIZED (
			   SELECT m.id, m.conversation_id FROM messages_fts f CROSS JOIN messages m ON m.rowid = f.rowid
			   WHERE messages_fts MATCH ?
			 ),
			 hit_conversations(id, leaf) AS MATERIALIZED (
			   SELECT hc.id, hc.active_leaf_id FROM conversations hc
			   WHERE hc.id IN (SELECT conversation_id FROM hits) AND hc.user_id = ?
			 ),
			 path(conversation_id, id) AS (
			   SELECT id, leaf FROM hit_conversations WHERE leaf IS NOT NULL
			   UNION
			   SELECT p.conversation_id, m.parent_id FROM path p CROSS JOIN messages m ON m.id = p.id
			   WHERE m.parent_id IS NOT NULL AND +m.conversation_id = p.conversation_id
			 ),
			 matched(conversation_id) AS MATERIALIZED (
			   SELECT h.conversation_id FROM hits h CROSS JOIN path p
			   WHERE p.conversation_id = h.conversation_id AND p.id = h.id
			   UNION
			   SELECT h.conversation_id FROM hits h CROSS JOIN hit_conversations hc
			   WHERE hc.id = h.conversation_id AND hc.leaf IS NULL
			 )
			 `
		: '';
	const ftsClause = withFts ? 'OR c.id IN (SELECT conversation_id FROM matched)' : '';
	// No run columns: they are correlated lookups, and search must stay one FTS
	// pass. Results then show without the agent run's "needs you" state.
	// has_board as a join (boards.conversation_id is unique): a correlated EXISTS would run per row.
	return `${cte}SELECT c.*, ${CODING_SUMMARY_COLUMNS}, bd.id IS NOT NULL AS has_board
		 FROM conversations c
		 LEFT JOIN coding_conversations cc ON cc.conversation_id = c.id
		 LEFT JOIN boards bd ON bd.conversation_id = c.id
		 WHERE c.user_id = ? AND c.kind = 'chat' AND c.deleted_at IS NULL
		   AND (c.title LIKE ? ESCAPE '!' OR cc.project_title LIKE ? ESCAPE '!' ${ftsClause})
		   ${privateClause(scope)}
		 ORDER BY c.pinned DESC, ${ACTIVITY_ORDER}
		 LIMIT ? OFFSET ?`;
}

export function countConversations(db: Db): number {
	return (
		db.prepare('SELECT COUNT(*) AS n FROM conversations WHERE deleted_at IS NULL').get() as {
			n: number;
		}
	).n;
}

export interface ConversationDailyCount {
	date: string;
	count: number;
}

export function conversationDailyCounts(db: Db, days: number): ConversationDailyCount[] {
	const from = Date.now() - days * 86400000;
	return db
		.prepare(
			`SELECT date(created_at / 1000, 'unixepoch') AS date,
			        COUNT(*) AS count
			 FROM conversations
			 WHERE deleted_at IS NULL AND created_at >= ?
			 GROUP BY date ORDER BY date`
		)
		.all(from) as ConversationDailyCount[];
}
