// DB access for canvas boards (migration 0101). The service (service.ts) owns every write that
// changes items; this module reads, and creates boards.
import { randomUUID } from 'node:crypto';
import type { Db } from '../db/index.js';
import { isItemType, type BoardItem, type BoardSnapshot } from '$lib/boards/items.js';

/** The two views of a conversation that has a canvas. */
export type ConversationView = 'chat' | 'canvas';

export interface BoardRow {
	id: string;
	conversation_id: string;
	version: number;
	preset: string;
	/** The view the user was last on; opening the conversation goes back to it. */
	last_view: ConversationView;
	created_at: number;
	updated_at: number;
}

export interface BoardItemRow {
	uid: string;
	board_id: string;
	id: string;
	type: string;
	parent_id: string | null;
	x: number;
	y: number;
	w: number;
	h: number;
	rotation: number;
	z: number;
	props: string;
	current_version_id: string | null;
	created_by: 'user' | 'ai';
	ai_turn_id: string | null;
	version: number;
	deleted_at: number | null;
	created_at: number;
	updated_at: number;
}

export interface BoardItemVersionRow {
	id: string;
	item_uid: string;
	n: number;
	summary: string | null;
	content: string;
	created_by: 'user' | 'ai';
	message_id: string | null;
	created_at: number;
}

export function getBoard(db: Db, boardId: string): BoardRow | undefined {
	return db.prepare('SELECT * FROM boards WHERE id = ?').get(boardId) as BoardRow | undefined;
}

export function getBoardByConversation(db: Db, conversationId: string): BoardRow | undefined {
	return db.prepare('SELECT * FROM boards WHERE conversation_id = ?').get(conversationId) as
		BoardRow | undefined;
}

/** Whether the conversation has a canvas (gates the board tools). */
export function hasBoard(db: Db, conversationId: string): boolean {
	return !!db.prepare('SELECT 1 FROM boards WHERE conversation_id = ?').get(conversationId);
}

/**
 * The board of a conversation the user owns, or undefined (also for someone else's board, so
 * callers answer 404 either way).
 */
export function getBoardForUser(db: Db, userId: string, boardId: string): BoardRow | undefined {
	return db
		.prepare(
			`SELECT b.* FROM boards b JOIN conversations c ON c.id = b.conversation_id
			 WHERE b.id = ? AND c.user_id = ? AND c.deleted_at IS NULL`
		)
		.get(boardId, userId) as BoardRow | undefined;
}

/** Creates the conversation's board if it has none; returns it either way. */
export function ensureBoard(
	db: Db,
	conversationId: string,
	preset = 'blank',
	now = Date.now()
): BoardRow {
	db.prepare(
		`INSERT INTO boards (id, conversation_id, preset, created_at, updated_at) VALUES (?, ?, ?, ?, ?)
		 ON CONFLICT (conversation_id) DO NOTHING`
	).run(randomUUID(), conversationId, preset, now, now);
	return getBoardByConversation(db, conversationId)!;
}

/** Remembers the view the user switched to; no-op when the conversation has no board. */
export function setBoardLastView(db: Db, conversationId: string, view: ConversationView): void {
	db.prepare('UPDATE boards SET last_view = ? WHERE conversation_id = ?').run(view, conversationId);
}

/**
 * The canvas of one of the user's chats, created on first use (the MCP gateway names it by
 * conversation id, so a coding agent can start a canvas without the user opening it first).
 * One created here starts with the chat as its last view: the user hasn't been on the canvas.
 * Undefined for someone else's, deleted or non-chat conversation.
 */
export function ensureBoardForConversationOwner(
	db: Db,
	userId: string,
	conversationId: string
): BoardRow | undefined {
	const owned = db
		.prepare(
			`SELECT 1 FROM conversations
			 WHERE id = ? AND user_id = ? AND kind = 'chat' AND deleted_at IS NULL`
		)
		.get(conversationId, userId);
	if (!owned) return undefined;
	const existing = getBoardByConversation(db, conversationId);
	if (existing) return existing;
	ensureBoard(db, conversationId);
	setBoardLastView(db, conversationId, 'chat');
	return getBoardByConversation(db, conversationId);
}

/**
 * The conversation's newest user message: the turn a gateway call (a coding agent working on
 * the canvas) is attributed to, so its changes get the AI badge and "Show changes".
 */
export function latestUserMessageId(db: Db, conversationId: string): string | null {
	const row = db
		.prepare(
			`SELECT id FROM messages WHERE conversation_id = ? AND role = 'user'
			 ORDER BY created_at DESC, rowid DESC LIMIT 1`
		)
		.get(conversationId) as { id: string } | undefined;
	return row?.id ?? null;
}

const ITEM_SELECT = `
	SELECT i.*, v.n AS v_n, v.summary AS v_summary,
		(SELECT COUNT(*) FROM board_item_versions c WHERE c.item_uid = i.uid) AS v_count
	FROM board_items i LEFT JOIN board_item_versions v ON v.id = i.current_version_id`;

type ItemJoinRow = BoardItemRow & { v_n: number | null; v_summary: string | null; v_count: number };

export function toBoardItem(row: ItemJoinRow): BoardItem {
	let props: Record<string, unknown> = {};
	try {
		props = JSON.parse(row.props) as Record<string, unknown>;
	} catch {
		// A corrupt row shows as an empty item rather than breaking the board.
	}
	return {
		id: row.id,
		type: isItemType(row.type) ? row.type : 'note',
		parentId: row.parent_id,
		x: row.x,
		y: row.y,
		w: row.w,
		h: row.h,
		rotation: row.rotation,
		z: row.z,
		props,
		html:
			row.current_version_id && row.v_n != null
				? {
						versionId: row.current_version_id,
						n: row.v_n,
						summary: row.v_summary,
						count: row.v_count
					}
				: null,
		createdBy: row.created_by,
		aiTurnId: row.ai_turn_id,
		version: row.version,
		updatedAt: row.updated_at
	};
}

/** Live items, back to front. */
export function listBoardItems(db: Db, boardId: string): BoardItem[] {
	return (
		db
			.prepare(
				`${ITEM_SELECT} WHERE i.board_id = ? AND i.deleted_at IS NULL ORDER BY i.z, i.created_at`
			)
			.all(boardId) as ItemJoinRow[]
	).map(toBoardItem);
}

/** Items by id (live or deleted), as the API shapes them. */
export function getBoardItems(db: Db, boardId: string, ids: readonly string[]): BoardItem[] {
	if (ids.length === 0) return [];
	const stmt = db.prepare(`${ITEM_SELECT} WHERE i.board_id = ? AND i.id = ?`);
	return ids
		.map((id) => stmt.get(boardId, id) as ItemJoinRow | undefined)
		.filter((r): r is ItemJoinRow => !!r)
		.map(toBoardItem);
}

export function loadBoardSnapshot(db: Db, board: BoardRow): BoardSnapshot {
	return {
		id: board.id,
		conversationId: board.conversation_id,
		version: board.version,
		preset: board.preset,
		items: listBoardItems(db, board.id)
	};
}

export function getItemRow(db: Db, boardId: string, id: string): BoardItemRow | undefined {
	return db.prepare('SELECT * FROM board_items WHERE board_id = ? AND id = ?').get(boardId, id) as
		BoardItemRow | undefined;
}

/** Whether the user resized this item: then its size is theirs, and new content doesn't change it. */
export function isSizedByUser(db: Db, boardId: string, id: string): boolean {
	return !!db
		.prepare(
			`SELECT 1 FROM board_ops o JOIN board_items i
			 ON i.board_id = o.board_id AND i.id = o.item_id AND i.uid = json_extract(o.after, '$.uid')
			 WHERE o.board_id = ? AND o.item_id = ? AND o.turn_id IS NULL AND o.before IS NOT NULL
			   AND (json_extract(o.before, '$.w') <> json_extract(o.after, '$.w')
			     OR json_extract(o.before, '$.h') <> json_extract(o.after, '$.h'))
			 LIMIT 1`
		)
		.get(boardId, id);
}

export function listItemVersions(db: Db, itemUid: string): Omit<BoardItemVersionRow, 'content'>[] {
	return db
		.prepare(
			'SELECT id, item_uid, n, summary, created_by, message_id, created_at FROM board_item_versions WHERE item_uid = ? ORDER BY n'
		)
		.all(itemUid) as Omit<BoardItemVersionRow, 'content'>[];
}

/** An HTML item's content: version `n`, or the current one. */
export function getItemHtml(
	db: Db,
	boardId: string,
	itemId: string,
	n?: number
): { content: string; n: number } | undefined {
	const item = getItemRow(db, boardId, itemId);
	if (!item || item.type !== 'html') return undefined;
	const row = (
		n != null
			? db
					.prepare('SELECT content, n FROM board_item_versions WHERE item_uid = ? AND n = ?')
					.get(item.uid, n)
			: db
					.prepare('SELECT content, n FROM board_item_versions WHERE id = ?')
					.get(item.current_version_id)
	) as { content: string; n: number } | undefined;
	return row;
}
