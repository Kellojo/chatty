import { randomUUID } from 'node:crypto';
import { withoutAlertSignal } from '$lib/agent-alerts.js';
import type { Db } from '../index.js';
import { detachBoardAttachments, relinkSharedAttachments } from './attachments.js';
import type { MessageMetadata } from '$lib/types.js';
import { recordWidgetUsage } from './widget-usage.js';

export interface PromptCharBreakdown {
	system: number;
	skills: number;
	memory?: number;
	tools: number;
	messages: number;
}

export interface MessageUsage {
	providerId: string;
	modelId: string;
	inputTokens: number | null;
	outputTokens: number | null;
	totalTokens: number | null;
	latencyMs: number | null;
	costUsd: number | null;
	/** Tokens the conversation holds after this reply: its final step's prompt plus output. */
	contextTokens?: number | null;
	/** The model's context window when the reply was generated. */
	contextLength?: number | null;
	/** Input tokens of the reply's final model call, the prompt `promptChars` describes. */
	promptTokens?: number | null;
	promptChars?: PromptCharBreakdown;
}

export interface MessageRow {
	rowid: number;
	id: string;
	conversation_id: string;
	role: string;
	parts: string;
	content_text: string;
	status: string;
	error: string | null;
	usage_json: string | null;
	/** MessageMetadata as JSON (e.g. the canvas selection a user message was sent with). */
	metadata_json: string | null;
	created_at: number;
	/** The previous message on this message's path; NULL for a first message. */
	parent_id: string | null;
}

/** Where a message sits among its alternative versions (only set when it has some). */
export interface MessageBranch {
	/** 0-based position among the versions, oldest first. */
	index: number;
	count: number;
	/** Every version's id, oldest first. */
	ids: string[];
}

export interface ChatMessage {
	id: string;
	conversationId: string;
	role: 'user' | 'assistant' | 'system';
	parts: unknown[];
	status: 'complete' | 'partial' | 'failed';
	error: string | null;
	usage: MessageUsage | null;
	createdAt: number;
	/** Set when the message has alternative versions (edits or regenerated replies). */
	branch?: MessageBranch;
	metadata?: MessageMetadata;
}

export function toPublic(row: MessageRow): ChatMessage {
	const metadata = row.metadata_json ? (JSON.parse(row.metadata_json) as MessageMetadata) : null;
	return {
		id: row.id,
		conversationId: row.conversation_id,
		role: row.role as ChatMessage['role'],
		parts: JSON.parse(row.parts) as unknown[],
		status: row.status as ChatMessage['status'],
		error: row.error,
		usage: row.usage_json ? (JSON.parse(row.usage_json) as MessageUsage) : null,
		createdAt: row.created_at,
		...(metadata ? { metadata } : {})
	};
}

export function extractText(parts: unknown[]): string {
	return parts
		.filter(
			(p): p is { type: 'text'; text: string } =>
				typeof p === 'object' && p !== null && (p as { type?: string }).type === 'text'
		)
		.map((p) => p.text)
		.join('\n');
}

/** What `content_text` holds, for previews and search: the text the chat shows. */
function storedText(parts: unknown[]): string {
	return withoutAlertSignal(extractText(parts));
}

// ── message tree ─────────────────────────────────────────────────────────────
// Messages form a tree: `parent_id` is the previous message on a message's path
// (NULL for the first one), and messages sharing a parent are alternative
// versions of each other (an edit or a regenerated reply). The conversation's
// `active_leaf_id` picks the branch that is shown and sent to the model: the
// active path is the walk from that leaf up to the root, in creation order.

interface PathRef {
	id: string;
	created_at: number;
	rowid: number;
}

const PATH_CTE = `WITH RECURSIVE path(id) AS (
	SELECT ?
	UNION
	SELECT m.parent_id FROM path p CROSS JOIN messages m ON m.id = p.id
	WHERE m.parent_id IS NOT NULL AND +m.conversation_id = ?
)`;

/**
 * The newest leaf in the subtree of `messageId` (the message itself when it has
 * no replies). Undefined when it is not a message of that conversation.
 */
export function newestLeafUnder(
	db: Db,
	conversationId: string,
	messageId: string
): string | undefined {
	const row = db
		.prepare(
			`WITH RECURSIVE sub(id) AS (
				SELECT id FROM messages WHERE id = ? AND +conversation_id = ?
				UNION
				SELECT m.id FROM sub s CROSS JOIN messages m ON m.parent_id = s.id
				WHERE +m.conversation_id = ?
			)
			SELECT m.id FROM sub CROSS JOIN messages m INDEXED BY idx_messages_tree ON m.id = sub.id
			WHERE NOT EXISTS (
				SELECT 1 FROM messages c WHERE c.parent_id = m.id AND +c.conversation_id = ?
			)
			ORDER BY m.created_at DESC, m.rowid DESC LIMIT 1`
		)
		.get(messageId, conversationId, conversationId, conversationId) as { id: string } | undefined;
	return row?.id;
}

/**
 * The leaf of the branch the conversation shows. A pointer that is unset or
 * dangling falls back to the newest message, and a pointer that has gained
 * replies (e.g. its newer sibling was removed) follows them to their newest leaf.
 */
export function activeLeafId(db: Db, conversationId: string): string | undefined {
	const pointer = (
		db.prepare('SELECT active_leaf_id FROM conversations WHERE id = ?').get(conversationId) as
			{ active_leaf_id: string | null } | undefined
	)?.active_leaf_id;
	const leaf = pointer ? newestLeafUnder(db, conversationId, pointer) : undefined;
	if (leaf) return leaf;
	const newest = db
		.prepare(
			`SELECT id FROM messages WHERE conversation_id = ?
			 ORDER BY created_at DESC, rowid DESC LIMIT 1`
		)
		.get(conversationId) as { id: string } | undefined;
	return newest ? newestLeafUnder(db, conversationId, newest.id) : undefined;
}

function setActiveLeaf(db: Db, conversationId: string, leafId: string): void {
	db.prepare('UPDATE conversations SET active_leaf_id = ? WHERE id = ?').run(
		leafId,
		conversationId
	);
}

/**
 * Shows the branch through `messageId`: its newest leaf becomes the active one.
 * Returns that leaf, or undefined when the message is not in the conversation.
 */
export function activateBranch(
	db: Db,
	conversationId: string,
	messageId: string
): string | undefined {
	const leaf = newestLeafUnder(db, conversationId, messageId);
	if (leaf) setActiveLeaf(db, conversationId, leaf);
	return leaf;
}

/** Ids (plus ordering keys) of the active path, oldest to newest. Light: no parts are read. */
function activePathRefs(db: Db, conversationId: string): PathRef[] {
	const leaf = activeLeafId(db, conversationId);
	if (!leaf) return [];
	return db
		.prepare(
			`${PATH_CTE}
			 SELECT m.id, m.created_at, m.rowid AS rowid FROM path CROSS JOIN messages m INDEXED BY idx_messages_tree ON m.id = path.id
			 WHERE +m.conversation_id = ? ORDER BY m.created_at, m.rowid`
		)
		.all(leaf, conversationId, conversationId) as PathRef[];
}

const ID_CHUNK = 500;

/** Full rows for path refs, in the refs' order. */
function rowsFor(db: Db, refs: PathRef[]): MessageRow[] {
	if (refs.length === 0) return [];
	const byId = new Map<string, MessageRow>();
	for (let i = 0; i < refs.length; i += ID_CHUNK) {
		const ids = refs.slice(i, i + ID_CHUNK).map((r) => r.id);
		const rows = db
			.prepare(`SELECT rowid, * FROM messages WHERE id IN (${ids.map(() => '?').join(', ')})`)
			.all(...ids) as MessageRow[];
		for (const row of rows) byId.set(row.id, row);
	}
	return refs.flatMap((r) => byId.get(r.id) ?? []);
}

/** Ids of the conversation's active path, oldest to newest. No message bodies are read. */
export function listActivePathIds(db: Db, conversationId: string): string[] {
	return activePathRefs(db, conversationId).map((r) => r.id);
}

export type MessageText = Pick<
	MessageRow,
	'id' | 'role' | 'content_text' | 'created_at' | 'status'
>;

/** The plain text (and a few fields) of the given messages, in the order of `ids`; `parts` is not read. */
export function getMessageTexts(db: Db, ids: string[]): MessageText[] {
	if (ids.length === 0) return [];
	const byId = new Map<string, MessageText>();
	for (let i = 0; i < ids.length; i += ID_CHUNK) {
		const chunk = ids.slice(i, i + ID_CHUNK);
		const rows = db
			.prepare(
				`SELECT id, role, content_text, created_at, status FROM messages WHERE id IN (${chunk.map(() => '?').join(', ')})`
			)
			.all(...chunk) as MessageText[];
		for (const row of rows) byId.set(row.id, row);
	}
	return ids.flatMap((id) => byId.get(id) ?? []);
}

/** The conversation's active path (see above), oldest to newest. */
export function listMessages(db: Db, conversationId: string): MessageRow[] {
	const leaf = activeLeafId(db, conversationId);
	if (!leaf) return [];
	return db
		.prepare(
			`${PATH_CTE}
			 SELECT m.rowid, m.* FROM path CROSS JOIN messages m ON m.id = path.id
			 WHERE +m.conversation_id = ? ORDER BY m.created_at, m.rowid`
		)
		.all(leaf, conversationId, conversationId) as MessageRow[];
}

/**
 * Lists the active path from `messageId` (inclusive) onwards, in the same order
 * as `listMessages`. Returns undefined when the anchor is not on the active
 * path, so callers can fall back to a full list.
 */
export function listMessagesFrom(
	db: Db,
	conversationId: string,
	messageId: string
): MessageRow[] | undefined {
	const refs = activePathRefs(db, conversationId);
	const index = refs.findIndex((r) => r.id === messageId);
	if (index === -1) return undefined;
	return rowsFor(db, refs.slice(index));
}

/**
 * Lists the active path after `messageId` (exclusive), in `listMessages` order.
 * Undefined when the anchor is not on the active path.
 */
export function listMessagesAfter(
	db: Db,
	conversationId: string,
	messageId: string
): MessageRow[] | undefined {
	const refs = activePathRefs(db, conversationId);
	const index = refs.findIndex((r) => r.id === messageId);
	if (index === -1) return undefined;
	return rowsFor(db, refs.slice(index + 1));
}

/**
 * The active path split after the first of `anchorIds` that lies on it: that
 * anchor and the rows after it. Without one on the path, the whole path is
 * returned. Only the returned rows are read in full.
 */
export function listMessagesAfterFirstOnPath(
	db: Db,
	conversationId: string,
	anchorIds: string[]
): { anchorId: string | undefined; rows: MessageRow[] } {
	const refs = activePathRefs(db, conversationId);
	const position = new Map(refs.map((r, i) => [r.id, i]));
	for (const id of anchorIds) {
		const index = position.get(id);
		if (index !== undefined) return { anchorId: id, rows: rowsFor(db, refs.slice(index + 1)) };
	}
	return { anchorId: undefined, rows: rowsFor(db, refs) };
}

export const MESSAGE_PAGE_SIZE = 60;
export const MAX_MESSAGE_PAGE_SIZE = 200;

export interface MessagePage {
	/** Oldest to newest, like `listMessages`. */
	rows: MessageRow[];
	/** Whether messages older than the first row exist. */
	hasOlder: boolean;
}

/**
 * The newest `limit` messages of the active path, or the newest `limit` before
 * the message `before`. Undefined when `before` is not on the active path.
 */
export function listMessagesPage(
	db: Db,
	conversationId: string,
	options: { before?: string | null; limit?: number } = {}
): MessagePage | undefined {
	const limit = Math.min(
		MAX_MESSAGE_PAGE_SIZE,
		Math.max(1, Math.floor(options.limit ?? MESSAGE_PAGE_SIZE))
	);
	const refs = activePathRefs(db, conversationId);
	let end = refs.length;
	if (options.before) {
		end = refs.findIndex((r) => r.id === options.before);
		if (end === -1) return undefined;
	}
	const start = Math.max(0, end - limit);
	return { rows: rowsFor(db, refs.slice(start, end)), hasOlder: start > 0 };
}

/**
 * The newest `limit` messages of the active path, oldest to newest (the tail of
 * `listMessages`). The walk up from the leaf stops after `limit` steps, so a
 * long history is never read beyond what is returned.
 */
export function listLatestMessages(db: Db, conversationId: string, limit: number): MessageRow[] {
	const n = Math.max(1, Math.floor(limit));
	const leaf = activeLeafId(db, conversationId);
	if (!leaf) return [];
	return db
		.prepare(
			`WITH RECURSIVE path(id, depth) AS (
				SELECT ?, 1
				UNION ALL
				SELECT m.parent_id, p.depth + 1 FROM path p CROSS JOIN messages m ON m.id = p.id
				WHERE m.parent_id IS NOT NULL AND +m.conversation_id = ? AND p.depth < ?
			)
			SELECT m.rowid, m.* FROM path CROSS JOIN messages m ON m.id = path.id
			WHERE +m.conversation_id = ? ORDER BY m.created_at, m.rowid`
		)
		.all(leaf, conversationId, n, conversationId) as MessageRow[];
}

/** The versions of each given message that has siblings, keyed by message id. */
export function branchesFor(
	db: Db,
	conversationId: string,
	rows: Pick<MessageRow, 'id'>[]
): Map<string, MessageBranch> {
	const result = new Map<string, MessageBranch>();
	if (rows.length === 0) return result;
	const ids = rows.map((r) => r.id);
	const parents = new Map<string, string | null>();
	for (let i = 0; i < ids.length; i += ID_CHUNK) {
		const chunk = ids.slice(i, i + ID_CHUNK);
		const found = db
			.prepare(
				`SELECT id, parent_id FROM messages
				 WHERE +conversation_id = ? AND id IN (${chunk.map(() => '?').join(', ')})`
			)
			.all(conversationId, ...chunk) as { id: string; parent_id: string | null }[];
		for (const row of found) parents.set(row.id, row.parent_id);
	}
	// Every sibling group in one query per chunk of parents (not one per parent).
	const groups = new Map<string | null, string[]>();
	const parentIds = [...new Set(parents.values())].filter((p): p is string => p !== null);
	for (let i = 0; i < parentIds.length; i += ID_CHUNK) {
		const chunk = parentIds.slice(i, i + ID_CHUNK);
		for (const parent of chunk) groups.set(parent, []);
		const children = db
			.prepare(
				`SELECT parent_id, id FROM messages
				 WHERE +conversation_id = ? AND parent_id IN (${chunk.map(() => '?').join(', ')})
				 ORDER BY parent_id, created_at, rowid`
			)
			.all(conversationId, ...chunk) as { parent_id: string; id: string }[];
		for (const row of children) groups.get(row.parent_id)!.push(row.id);
	}
	if ([...parents.values()].includes(null)) {
		const roots = db
			.prepare(
				`SELECT id FROM messages WHERE conversation_id = ? AND parent_id IS NULL
				 ORDER BY created_at, rowid`
			)
			.all(conversationId) as { id: string }[];
		groups.set(
			null,
			roots.map((r) => r.id)
		);
	}
	for (const id of ids) {
		if (!parents.has(id)) continue;
		const group = groups.get(parents.get(id)!)!;
		if (group.length > 1) {
			result.set(id, { index: group.indexOf(id), count: group.length, ids: group });
		}
	}
	return result;
}

/** `toPublic` for rows of one conversation, with their branch info attached. */
export function toPublicWithBranches(
	db: Db,
	conversationId: string,
	rows: MessageRow[]
): ChatMessage[] {
	const branches = branchesFor(db, conversationId, rows);
	return rows.map((row) => {
		const message = toPublic(row);
		const branch = branches.get(row.id);
		return branch ? { ...message, branch } : message;
	});
}

export function countMessages(db: Db, conversationId: string): number {
	const row = db
		.prepare('SELECT COUNT(*) AS count FROM messages WHERE conversation_id = ?')
		.get(conversationId) as { count: number };
	return row.count;
}

/**
 * The conversation a message belongs to, or undefined when there is no such
 * message. For existence and ownership checks: unlike `getMessage` it doesn't
 * read `parts` (coding replies run to hundreds of KB), as `conversation_id`
 * comes before it in the row.
 */
export function messageConversationId(db: Db, id: string): string | undefined {
	const row = db.prepare('SELECT conversation_id FROM messages WHERE id = ?').get(id) as
		{ conversation_id: string } | undefined;
	return row?.conversation_id;
}

export function getMessage(db: Db, id: string): MessageRow | undefined {
	return db.prepare('SELECT rowid, * FROM messages WHERE id = ?').get(id) as MessageRow | undefined;
}

/** A message's fields other than `parts` and `content_text`. */
export type MessageMeta = Pick<
	MessageRow,
	'id' | 'conversation_id' | 'role' | 'status' | 'error' | 'created_at' | 'parent_id'
>;

/**
 * A message without its `parts` (and text), for callers that only need its
 * role, status or place in the tree. The columns after `parts` still make
 * SQLite walk a large row's overflow pages, but the parts string is never
 * copied out or parsed.
 */
export function getMessageMeta(db: Db, id: string): MessageMeta | undefined {
	return db
		.prepare(
			'SELECT id, conversation_id, role, status, error, created_at, parent_id FROM messages WHERE id = ?'
		)
		.get(id) as MessageMeta | undefined;
}

/**
 * A message's status and error, and whether its stored parts equal
 * `partsJson`: compared in SQLite, so a large reply's parts are never copied
 * out of the database just to find they haven't changed. Undefined when the
 * message isn't in that conversation.
 */
export function compareMessageParts(
	db: Db,
	id: string,
	conversationId: string,
	partsJson: string
): { status: string; error: string | null; partsEqual: boolean } | undefined {
	const row = db
		.prepare(
			'SELECT status, error, parts = ? AS same FROM messages WHERE id = ? AND conversation_id = ?'
		)
		.get(partsJson, id, conversationId) as
		{ status: string; error: string | null; same: number } | undefined;
	return row && { status: row.status, error: row.error, partsEqual: row.same === 1 };
}

export interface CreateMessageInput {
	id?: string;
	conversationId: string;
	role: 'user' | 'assistant' | 'system';
	parts: unknown[];
	status?: 'complete' | 'partial' | 'failed';
	error?: string | null;
	usage?: MessageUsage | null;
	createdAt?: number;
	/**
	 * The message this one follows. Omitted, it continues the active branch;
	 * an earlier message starts a new branch from there (null: a new first
	 * message). Either way the new message becomes the active leaf.
	 */
	parentId?: string | null;
}

export function createMessage(db: Db, input: CreateMessageInput): MessageRow {
	const id = input.id ?? randomUUID();
	return db.transaction(() => {
		const parentId =
			input.parentId !== undefined
				? input.parentId
				: (activeLeafId(db, input.conversationId) ?? null);
		const row = insertMessageRow(db, id, input, parentId);
		setActiveLeaf(db, input.conversationId, id);
		return row;
	})();
}

/**
 * Puts the messages of the active path that are named in `ids` in that order.
 * Any other message on the path stays right after the one it follows now.
 * Timestamps out of step with the order are moved back to just before the next
 * message's (never forward, so later messages still sort after these). Returns
 * whether anything changed.
 */
export function orderActivePath(db: Db, conversationId: string, ids: readonly string[]): boolean {
	return db.transaction(() => {
		const path = activePathRefs(db, conversationId);
		const onPath = new Set(path.map((ref) => ref.id));
		const wanted = [...new Set(ids)].filter((id) => onPath.has(id));
		const groups = new Map<string, PathRef[]>(wanted.map((id) => [id, []]));
		const ordered: PathRef[] = [];
		let group = ordered;
		for (const ref of path) {
			group = groups.get(ref.id) ?? group;
			group.push(ref);
		}
		for (const id of wanted) ordered.push(...groups.get(id)!);

		const setTime = db.prepare('UPDATE messages SET created_at = ? WHERE id = ?');
		const setParent = db.prepare(
			'UPDATE messages SET parent_id = ? WHERE id = ? AND parent_id IS NOT ?'
		);
		let changed = false;
		let next: PathRef | undefined;
		for (const ref of ordered.toReversed()) {
			let createdAt = ref.created_at;
			if (
				next &&
				(createdAt > next.created_at || (createdAt === next.created_at && ref.rowid > next.rowid))
			) {
				createdAt = next.created_at - 1;
				setTime.run(createdAt, ref.id);
				changed = true;
			}
			next = { ...ref, created_at: createdAt };
		}
		for (const [i, ref] of ordered.entries()) {
			const parentId = ordered[i - 1]?.id ?? null;
			if (setParent.run(parentId, ref.id, parentId).changes > 0) changed = true;
		}
		if (changed) setActiveLeaf(db, conversationId, ordered.at(-1)!.id);
		return changed;
	})();
}

/**
 * Inserts a message and returns its row, built from what was written rather
 * than read back: every column is given, and the only insert trigger
 * (messages_fts_insert) writes to the FTS index, not to the row.
 */
function insertMessageRow(
	db: Db,
	id: string,
	input: Omit<CreateMessageInput, 'parentId'>,
	parentId: string | null
): MessageRow {
	const row: Omit<MessageRow, 'rowid'> = {
		id,
		conversation_id: input.conversationId,
		role: input.role,
		parts: JSON.stringify(input.parts),
		content_text: storedText(input.parts),
		status: input.status ?? 'complete',
		error: input.error ?? null,
		usage_json: input.usage ? JSON.stringify(input.usage) : null,
		metadata_json: null,
		created_at: input.createdAt ?? Date.now(),
		parent_id: parentId
	};
	const { lastInsertRowid } = db
		.prepare(
			`INSERT INTO messages (id, conversation_id, role, parts, content_text, status, error, usage_json, created_at, parent_id)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
		)
		.run(
			row.id,
			row.conversation_id,
			row.role,
			row.parts,
			row.content_text,
			row.status,
			row.error,
			row.usage_json,
			row.created_at,
			row.parent_id
		);
	if (row.role === 'assistant' && row.status !== 'partial') recordWidgetUsage(db, id, input.parts);
	return { rowid: Number(lastInsertRowid), ...row };
}

/** Merges `patch` into a message's metadata; an undefined key is removed. */
export function setMessageMetadata(db: Db, id: string, patch: Partial<MessageMetadata>): void {
	const row = db.prepare('SELECT metadata_json FROM messages WHERE id = ?').get(id) as
		{ metadata_json: string | null } | undefined;
	if (!row) return;
	const merged: Record<string, unknown> = {
		...(row.metadata_json ? (JSON.parse(row.metadata_json) as MessageMetadata) : {}),
		...patch
	};
	for (const key of Object.keys(merged)) if (merged[key] === undefined) delete merged[key];
	const json = Object.keys(merged).length > 0 ? JSON.stringify(merged) : null;
	db.prepare('UPDATE messages SET metadata_json = ? WHERE id = ?').run(json, id);
}

export function updateMessage(
	db: Db,
	id: string,
	patch: {
		parts?: unknown[];
		status?: 'complete' | 'partial' | 'failed';
		error?: string | null;
		usage?: MessageUsage | null;
	}
): MessageRow | undefined {
	const existing = getMessage(db, id);
	if (!existing) return undefined;
	const parts = patch.parts !== undefined ? JSON.stringify(patch.parts) : existing.parts;
	const status = patch.status ?? existing.status;
	const error = patch.error !== undefined ? patch.error : existing.error;
	const usage =
		patch.usage !== undefined
			? patch.usage
				? JSON.stringify(patch.usage)
				: null
			: existing.usage_json;
	// Writing content_text re-indexes the row in FTS (see the messages_fts_update
	// trigger), so a message still being streamed only updates its parts; the
	// text is written once it settles, and only when it actually changed.
	const settledParts =
		status === 'partial' ? null : (patch.parts ?? (JSON.parse(existing.parts) as unknown[]));
	const text = settledParts ? storedText(settledParts) : existing.content_text;
	const { changes } =
		text !== existing.content_text
			? db
					.prepare(
						'UPDATE messages SET parts = ?, content_text = ?, status = ?, error = ?, usage_json = ? WHERE id = ?'
					)
					.run(parts, text, status, error, usage, id)
			: db
					.prepare(
						'UPDATE messages SET parts = ?, status = ?, error = ?, usage_json = ? WHERE id = ?'
					)
					.run(parts, status, error, usage, id);
	if (changes === 0) return undefined;
	// Settling, or new parts for a settled reply: its widgets are counted again.
	if (
		settledParts &&
		existing.role === 'assistant' &&
		(patch.parts !== undefined || existing.status === 'partial')
	)
		recordWidgetUsage(db, id, settledParts);
	// Built from what was just written rather than read back: rows run to
	// hundreds of KB, and nothing else (no trigger) changes them on update.
	return { ...existing, parts, content_text: text, status, error, usage_json: usage };
}

/**
 * Saves the parts of a message still being generated ('partial'): one UPDATE,
 * without reading the row first as {@link updateMessage} does. Like it, it
 * leaves `content_text` alone while the message is partial. False when there
 * is no such message or it has settled meanwhile (its final parts win).
 */
export function updateMessageParts(db: Db, id: string, partsJson: string): boolean {
	return (
		db
			.prepare("UPDATE messages SET parts = ? WHERE id = ? AND status = 'partial'")
			.run(partsJson, id).changes > 0
	);
}

/**
 * Puts a message back into 'partial' (being generated again) and clears its
 * error, without reading it first. Its text stays as it is, as with
 * `updateMessage(db, id, { status: 'partial', error: null })`.
 */
export function reopenMessage(db: Db, id: string): boolean {
	return (
		db.prepare("UPDATE messages SET status = 'partial', error = NULL WHERE id = ?").run(id)
			.changes > 0
	);
}

/** Size (chars of parts JSON) up to which a partial message is saved at the base interval. */
const FREE_SAVE_SIZE = 16 * 1024;
/** Chars of parts JSON per extra millisecond between saves (~1 s more per 50 KB). */
const SAVE_CHARS_PER_MS = 50;
export const MAX_PARTIAL_SAVE_INTERVAL_MS = 10_000;

/**
 * How long to wait between saves of a message still being generated, given
 * the size of its parts JSON. Each save rewrites the whole row, overflow pages
 * included, so a reply of a few hundred KB costs that much WAL per save:
 * `baseMs` while small, about a second more per 50 KB beyond that, at most
 * {@link MAX_PARTIAL_SAVE_INTERVAL_MS}. Live clients follow the stream; the
 * saved copy is for reloads and crash recovery.
 */
export function partialSaveIntervalMs(size: number, baseMs: number): number {
	const extra = Math.max(0, size - FREE_SAVE_SIZE) / SAVE_CHARS_PER_MS;
	return Math.min(MAX_PARTIAL_SAVE_INTERVAL_MS, baseMs + extra);
}

/**
 * Settles responses whose generation died with the previous process. Call at
 * startup only, while nothing can be streaming. Responses that never produced
 * any output are removed, as they are when a live stream ends empty.
 */
export function finalizeInterruptedMessages(db: Db): number {
	return db.transaction(() => {
		const removed = db
			.prepare("DELETE FROM messages WHERE status = 'partial' AND parts = '[]'")
			.run().changes;
		// Partial rows never had their text indexed, so settle it along with them.
		const rows = db
			.prepare("SELECT id, role, parts, content_text FROM messages WHERE status = 'partial'")
			.all() as Pick<MessageRow, 'id' | 'role' | 'parts' | 'content_text'>[];
		const settle = db.prepare(
			"UPDATE messages SET status = 'failed', error = 'Interrupted before completion' WHERE id = ?"
		);
		const settleWithText = db.prepare(
			"UPDATE messages SET status = 'failed', error = 'Interrupted before completion', content_text = ? WHERE id = ?"
		);
		for (const row of rows) {
			const parts = JSON.parse(row.parts) as unknown[];
			const text = storedText(parts);
			if (text === row.content_text) settle.run(row.id);
			else settleWithText.run(text, row.id);
			if (row.role === 'assistant') recordWidgetUsage(db, row.id, parts);
		}
		return removed + rows.length;
	})();
}

/**
 * Deletes one message. Its replies move up to its parent and an active leaf on
 * it moves back to the parent (the messages_branch_delete trigger), so the rest
 * of the tree stays connected.
 */
export function deleteMessage(db: Db, id: string): boolean {
	return db.prepare('DELETE FROM messages WHERE id = ?').run(id).changes > 0;
}

export type DeleteBranchResult =
	| { ok: true; deletedIds: string[]; attachmentPaths: string[] }
	| { ok: false; reason: 'not_found' | 'only_version' };

/**
 * Deletes one version: `messageId` and every message after it in its subtree
 * (unlike `deleteMessage`, nothing is reattached). The only version of a
 * message can't be deleted. When the active path ran through it, the newest
 * remaining sibling's newest leaf becomes active. Summaries anchored on a
 * deleted message go with it; attachment rows cascade (except those a
 * remaining message or the canvas also uses, which are kept), and the stored paths no
 * other row uses are returned so the caller can remove their files.
 */
export function deleteBranch(
	db: Db,
	conversationId: string,
	messageId: string
): DeleteBranchResult {
	return db.transaction((): DeleteBranchResult => {
		const target = db
			.prepare('SELECT parent_id FROM messages WHERE id = ? AND conversation_id = ?')
			.get(messageId, conversationId) as { parent_id: string | null } | undefined;
		if (!target) return { ok: false, reason: 'not_found' };
		const siblings = (
			target.parent_id === null
				? db
						.prepare(
							`SELECT id FROM messages WHERE conversation_id = ? AND parent_id IS NULL
							 ORDER BY created_at DESC, rowid DESC`
						)
						.all(conversationId)
				: db
						.prepare(
							`SELECT id FROM messages WHERE parent_id = ? AND +conversation_id = ?
							 ORDER BY created_at DESC, rowid DESC`
						)
						.all(target.parent_id, conversationId)
		) as { id: string }[];
		const remaining = siblings.filter((s) => s.id !== messageId);
		if (remaining.length === 0) return { ok: false, reason: 'only_version' };

		// Deepest first: a message is only deleted once its replies are gone, so
		// the messages_branch_delete trigger has nothing to reattach.
		const subtree = (
			db
				.prepare(
					`WITH RECURSIVE sub(id, depth) AS (
						SELECT ?, 0
						UNION ALL
						SELECT m.id, s.depth + 1 FROM sub s CROSS JOIN messages m ON m.parent_id = s.id
						WHERE +m.conversation_id = ?
					)
					SELECT id FROM sub ORDER BY depth DESC`
				)
				.all(messageId, conversationId) as { id: string }[]
		).map((r) => r.id);
		const leaf = activeLeafId(db, conversationId);
		const wasActive = leaf !== undefined && subtree.includes(leaf);

		const attachmentPaths = new Set<string>();
		const dropSummaries = db.prepare(
			'DELETE FROM conversation_summaries WHERE conversation_id = ? AND through_message_id = ?'
		);
		const pathsOf = db.prepare('SELECT path FROM attachments WHERE message_id = ?');
		const remove = db.prepare('DELETE FROM messages WHERE id = ?');
		relinkSharedAttachments(db, conversationId, subtree);
		for (const id of subtree) {
			detachBoardAttachments(db, id);
			for (const row of pathsOf.all(id) as { path: string }[]) attachmentPaths.add(row.path);
			dropSummaries.run(conversationId, id);
			remove.run(id);
		}
		const stillUsed = db.prepare('SELECT 1 FROM attachments WHERE path = ? LIMIT 1');
		if (wasActive) activateBranch(db, conversationId, remaining[0].id);
		return {
			ok: true,
			deletedIds: subtree,
			attachmentPaths: [...attachmentPaths].filter((p) => !stillUsed.get(p))
		};
	})();
}
