// Every change to a canvas board goes through applyOps: user edits from the canvas and AI tool
// calls alike. One call = one SQLite transaction, one board version, one board.updated event.
// See docs/canvas/PLAN.md §2 (decision 3), §4 and §6.5.
import { randomUUID } from 'node:crypto';
import { ZodError } from 'zod';
import type { Db } from '../db/index.js';
import { publishServerEvent } from '../events/bus.js';
import {
	ITEM_SIZES,
	parseItemProps,
	type BoardItem,
	type BoardItemType
} from '$lib/boards/items.js';
import {
	boardOpsSchema,
	MAX_ITEMS_PER_BOARD,
	type AddOp,
	type BoardOp,
	type UpdateOp
} from '$lib/boards/ops.js';
import { getBoard, getBoardItems, getItemRow, type BoardItemRow } from './repo.js';

/** Who makes a change. AI changes carry their turn (the user message the turn answers). */
export type BoardActor =
	| { kind: 'user' }
	| { kind: 'ai'; turnId: string | null; signal?: AbortSignal };

/** A change the board refused; the message is meant for the model or the user as is. */
export class BoardOpError extends Error {}

export interface ApplyResult {
	version: number;
	/** Items created or changed by this call, as they are now. */
	items: BoardItem[];
	/** Ids deleted by this call. */
	deleted: string[];
	/** Ids of items this call created, in op order. */
	created: string[];
}

const PLACEHOLDER_HTML =
	'<!doctype html><meta charset="utf-8"><body style="font:14px system-ui,sans-serif;padding:24px;color:#888">Empty page</body>';

function describeZod(e: ZodError): string {
	return e.issues.map((i) => `${i.path.join('.') || 'value'}: ${i.message}`).join('; ');
}

/** Parses untrusted ops (API body or tool input), naming the first problem. */
export function parseOps(input: unknown): BoardOp[] {
	const parsed = boardOpsSchema.safeParse(input);
	if (!parsed.success) throw new BoardOpError(describeZod(parsed.error));
	return parsed.data;
}

function nextId(db: Db, boardId: string, type: BoardItemType): string {
	const prefix = { note: 'n', text: 't', image: 'img', html: 'page', frame: 'f', arrow: 'a' }[type];
	const rows = db
		.prepare("SELECT id FROM board_items WHERE board_id = ? AND id LIKE ? || '%'")
		.all(boardId, prefix) as { id: string }[];
	let max = 0;
	for (const { id } of rows) {
		const n = Number(id.slice(prefix.length));
		if (Number.isInteger(n) && n > max) max = n;
	}
	return `${prefix}${max + 1}`;
}

/**
 * Applies `ops` to the board atomically. Throws BoardOpError (nothing applied) when any op is
 * invalid. Publishes one `board.updated` to the board owner after the commit.
 */
export function applyOps(
	db: Db,
	userId: string,
	boardId: string,
	ops: readonly BoardOp[],
	actor: BoardActor,
	now = Date.now()
): ApplyResult {
	if (actor.kind === 'ai' && actor.signal?.aborted) throw new BoardOpError('turn superseded');
	const isAi = actor.kind === 'ai';
	const turnId = isAi ? actor.turnId : null;

	const result = db.transaction((): ApplyResult & { conversationId: string } => {
		const board = getBoard(db, boardId);
		if (!board) throw new BoardOpError('board not found');
		const touched = new Set<string>();
		const deleted: string[] = [];
		const created: string[] = [];
		const before = new Map<string, BoardItemRow | null>();

		const remember = (id: string, row: BoardItemRow | null) => {
			if (!before.has(id)) before.set(id, row ? { ...row } : null);
		};
		const live = (id: string): BoardItemRow => {
			const row = getItemRow(db, boardId, id);
			if (!row || row.deleted_at !== null) throw new BoardOpError(`item ${id} does not exist`);
			return row;
		};
		const zBounds = () =>
			db
				.prepare('SELECT MIN(z) AS lo, MAX(z) AS hi FROM board_items WHERE board_id = ? AND deleted_at IS NULL')
				.get(boardId) as { lo: number | null; hi: number | null };
		const checkParent = (parentId: string | null | undefined, selfId: string) => {
			if (parentId == null) return;
			if (parentId === selfId) throw new BoardOpError(`item ${selfId} can't be its own frame`);
			const p = getItemRow(db, boardId, parentId);
			if (!p || p.deleted_at !== null) throw new BoardOpError(`frame ${parentId} does not exist`);
			if (p.type !== 'frame') throw new BoardOpError(`${parentId} is a ${p.type}, not a frame`);
		};
		const validProps = (type: BoardItemType, props: unknown, id: string) => {
			try {
				return parseItemProps(type, props);
			} catch (e) {
				if (e instanceof ZodError) throw new BoardOpError(`${id}: ${describeZod(e)}`);
				throw e;
			}
		};
		const addVersion = (itemUid: string, html: string, summary: string | undefined) => {
			const n =
				((db.prepare('SELECT MAX(n) AS n FROM board_item_versions WHERE item_uid = ?').get(itemUid) as { n: number | null }).n ?? 0) + 1;
			const id = randomUUID();
			db.prepare(
				`INSERT INTO board_item_versions (id, item_uid, n, summary, content, created_by, message_id, created_at)
				 VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
			).run(id, itemUid, n, summary ?? (n === 1 ? 'First version' : null), html, isAi ? 'ai' : 'user', turnId, now);
			return id;
		};
		const bump = (row: BoardItemRow) => {
			db.prepare(
				'UPDATE board_items SET version = version + 1, updated_at = ?, ai_turn_id = ? WHERE uid = ?'
			).run(now, isAi ? turnId : null, row.uid);
			touched.add(row.id);
		};

		const add = (op: AddOp) => {
			const id = op.id ?? nextId(db, boardId, op.type);
			const existing = getItemRow(db, boardId, id);
			if (existing && existing.deleted_at === null) throw new BoardOpError(`id ${id} is already used`);
			// A deleted item's id is free again: its old row (and versions) go for good.
			if (existing) db.prepare('DELETE FROM board_items WHERE uid = ?').run(existing.uid);
			checkParent(op.parentId, id);
			const props = validProps(op.type, op.props, id);
			const size = ITEM_SIZES[op.type];
			const { lo, hi } = zBounds();
			// Frames sit behind everything so their contents stay clickable.
			const z = op.type === 'frame' ? (lo ?? 0) - 1 : (hi ?? 0) + 1;
			const uid = randomUUID();
			db.prepare(
				`INSERT INTO board_items (uid, board_id, id, type, parent_id, x, y, w, h, rotation, z, props,
					created_by, ai_turn_id, version, created_at, updated_at)
				 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
			).run(
				uid, boardId, id, op.type, op.parentId ?? null, op.x, op.y,
				Math.max(size.minW, op.w ?? size.w), Math.max(size.minH, op.h ?? size.h),
				op.rotation ?? 0, z, JSON.stringify(props), isAi ? 'ai' : 'user', turnId, now, now
			);
			if (op.type === 'html') {
				const versionId = addVersion(uid, op.html ?? PLACEHOLDER_HTML, op.summary);
				db.prepare('UPDATE board_items SET current_version_id = ? WHERE uid = ?').run(versionId, uid);
			}
			remember(id, null);
			touched.add(id);
			created.push(id);
		};

		const update = (op: UpdateOp) => {
			const row = live(op.id);
			remember(op.id, row);
			const type = row.type as BoardItemType;
			if (op.parentId !== undefined) checkParent(op.parentId, op.id);
			if (op.parentId && type === 'frame') throw new BoardOpError(`frames can't be nested (${op.id})`);
			let props = row.props;
			if (op.props) {
				const merged = { ...(JSON.parse(row.props) as Record<string, unknown>), ...op.props };
				props = JSON.stringify(validProps(type, merged, op.id));
			}
			const size = ITEM_SIZES[type];
			const x = op.x ?? row.x;
			const y = op.y ?? row.y;
			let z = op.z ?? row.z;
			if (op.order) {
				const { lo, hi } = zBounds();
				z = op.order === 'front' ? (hi ?? 0) + 1 : (lo ?? 0) - 1;
			}
			db.prepare(
				`UPDATE board_items SET x = ?, y = ?, w = ?, h = ?, rotation = ?, parent_id = ?, props = ?, z = ? WHERE uid = ?`
			).run(
				x, y,
				op.w != null ? Math.max(size.minW, op.w) : row.w,
				op.h != null ? Math.max(size.minH, op.h) : row.h,
				op.rotation ?? row.rotation,
				op.parentId !== undefined ? op.parentId : row.parent_id,
				props, z, row.uid
			);
			bump(row);
			// A moved frame takes its contents along.
			const dx = x - row.x;
			const dy = y - row.y;
			if (type === 'frame' && (dx !== 0 || dy !== 0)) {
				const children = db
					.prepare('SELECT * FROM board_items WHERE board_id = ? AND parent_id = ? AND deleted_at IS NULL')
					.all(boardId, op.id) as BoardItemRow[];
				for (const child of children) {
					remember(child.id, child);
					db.prepare('UPDATE board_items SET x = x + ?, y = y + ? WHERE uid = ?').run(dx, dy, child.uid);
					bump(child);
				}
			}
		};

		const softDelete = (row: BoardItemRow) => {
			remember(row.id, row);
			db.prepare('UPDATE board_items SET deleted_at = ?, version = version + 1, updated_at = ? WHERE uid = ?').run(now, now, row.uid);
			deleted.push(row.id);
			touched.delete(row.id);
		};

		for (const op of ops) {
			switch (op.op) {
				case 'add':
					add(op);
					break;
				case 'update':
					update(op);
					break;
				case 'setHtml': {
					const row = live(op.id);
					if (row.type !== 'html') throw new BoardOpError(`${op.id} is a ${row.type}, not an html item`);
					remember(op.id, row);
					const versionId = addVersion(row.uid, op.html, op.summary);
					db.prepare('UPDATE board_items SET current_version_id = ? WHERE uid = ?').run(versionId, row.uid);
					bump(row);
					break;
				}
				case 'selectVersion': {
					const row = live(op.id);
					const v = db
						.prepare('SELECT id FROM board_item_versions WHERE item_uid = ? AND n = ?')
						.get(row.uid, op.n) as { id: string } | undefined;
					if (!v) throw new BoardOpError(`${op.id} has no version ${op.n}`);
					remember(op.id, row);
					db.prepare('UPDATE board_items SET current_version_id = ? WHERE uid = ?').run(v.id, row.uid);
					bump(row);
					break;
				}
				case 'delete': {
					const row = live(op.id);
					const children =
						row.type === 'frame'
							? (db
									.prepare('SELECT * FROM board_items WHERE board_id = ? AND parent_id = ? AND deleted_at IS NULL')
									.all(boardId, op.id) as BoardItemRow[])
							: [];
					for (const child of children) {
						if (op.withChildren) softDelete(child);
						else {
							remember(child.id, child);
							db.prepare('UPDATE board_items SET parent_id = NULL WHERE uid = ?').run(child.uid);
							bump(child);
						}
					}
					softDelete(row);
					break;
				}
				case 'restore': {
					const row = getItemRow(db, boardId, op.id);
					if (!row) throw new BoardOpError(`item ${op.id} does not exist`);
					if (row.deleted_at === null) break;
					remember(op.id, row);
					const parent = row.parent_id ? getItemRow(db, boardId, row.parent_id) : undefined;
					const keepParent = parent && parent.deleted_at === null ? row.parent_id : null;
					db.prepare('UPDATE board_items SET deleted_at = NULL, parent_id = ? WHERE uid = ?').run(keepParent, row.uid);
					bump(row);
					const i = deleted.indexOf(op.id);
					if (i >= 0) deleted.splice(i, 1);
					break;
				}
			}
		}

		const count = (
			db.prepare('SELECT COUNT(*) AS n FROM board_items WHERE board_id = ? AND deleted_at IS NULL').get(boardId) as { n: number }
		).n;
		if (count > MAX_ITEMS_PER_BOARD)
			throw new BoardOpError(`a board holds at most ${MAX_ITEMS_PER_BOARD} items`);

		// The op log: one row per item this call changed, before and after.
		const log = db.prepare(
			`INSERT INTO board_ops (board_id, turn_id, kind, item_id, before, after, created_at)
			 VALUES (?, ?, 'item', ?, ?, ?, ?)`
		);
		for (const [id, prev] of before) {
			const after = getItemRow(db, boardId, id) ?? null;
			log.run(boardId, turnId, id, prev ? JSON.stringify(prev) : null, after ? JSON.stringify(after) : null, now);
		}

		db.prepare('UPDATE boards SET version = version + 1, updated_at = ? WHERE id = ?').run(now, boardId);
		const version = board.version + 1;
		return {
			version,
			items: getBoardItems(db, boardId, [...touched]).filter((i) => !deleted.includes(i.id)),
			deleted: [...new Set(deleted)],
			created,
			conversationId: board.conversation_id
		};
	})();

	publishServerEvent(userId, {
		type: 'board.updated',
		conversationId: result.conversationId,
		boardId,
		version: result.version,
		items: result.items,
		deleted: result.deleted,
		turnId
	});
	return { version: result.version, items: result.items, deleted: result.deleted, created: result.created };
}

/**
 * Reverts the board changes of AI turns (the user messages they answered), newest first. An item
 * the user changed after the turn is skipped. The revert is logged as user ops, so it can itself
 * be undone. Returns the ids skipped. Used when a message is regenerated or edited (§6.5).
 */
export function revertTurns(
	db: Db,
	userId: string,
	boardId: string,
	turnIds: readonly string[],
	now = Date.now()
): { reverted: string[]; skipped: string[] } {
	if (turnIds.length === 0) return { reverted: [], skipped: [] };
	const board = getBoard(db, boardId);
	if (!board) return { reverted: [], skipped: [] };
	const placeholders = turnIds.map(() => '?').join(',');
	const opRows = db
		.prepare(
			`SELECT id, item_id, before, after FROM board_ops
			 WHERE board_id = ? AND kind = 'item' AND turn_id IN (${placeholders}) ORDER BY id DESC`
		)
		.all(boardId, ...turnIds) as { id: number; item_id: string; before: string | null; after: string | null }[];
	if (opRows.length === 0) return { reverted: [], skipped: [] };

	const result = db.transaction(() => {
		const reverted = new Set<string>();
		const skipped = new Set<string>();
		const changed = new Set<string>();
		const deleted = new Set<string>();
		const log = db.prepare(
			`INSERT INTO board_ops (board_id, turn_id, kind, item_id, before, after, created_at)
			 VALUES (?, NULL, 'item', ?, ?, ?, ?)`
		);
		for (const op of opRows) {
			const current = getItemRow(db, boardId, op.item_id);
			const after = op.after ? (JSON.parse(op.after) as BoardItemRow) : null;
			// Changed since (by the user, or a later turn not being reverted): leave it alone. An item
			// this revert already restored is in exactly this op's after-state (ops go newest first).
			if (!reverted.has(op.item_id) && (current?.version ?? null) !== (after?.version ?? null)) {
				skipped.add(op.item_id);
				continue;
			}
			const prev = op.before ? (JSON.parse(op.before) as BoardItemRow) : null;
			if (!prev) {
				if (current && current.deleted_at === null) {
					db.prepare('UPDATE board_items SET deleted_at = ?, version = version + 1, updated_at = ? WHERE uid = ?').run(now, now, current.uid);
					deleted.add(op.item_id);
				}
			} else if (current) {
				db.prepare(
					`UPDATE board_items SET parent_id = ?, x = ?, y = ?, w = ?, h = ?, rotation = ?, z = ?, props = ?,
						current_version_id = ?, ai_turn_id = NULL, deleted_at = ?, version = version + 1, updated_at = ?
					 WHERE uid = ?`
				).run(prev.parent_id, prev.x, prev.y, prev.w, prev.h, prev.rotation, prev.z, prev.props,
					prev.current_version_id, prev.deleted_at, now, current.uid);
				if (prev.deleted_at !== null) deleted.add(op.item_id);
				else changed.add(op.item_id);
			}
			reverted.add(op.item_id);
			log.run(boardId, op.item_id, current ? JSON.stringify(current) : null,
				JSON.stringify(getItemRow(db, boardId, op.item_id) ?? null), now);
		}
		db.prepare('UPDATE boards SET version = version + 1, updated_at = ? WHERE id = ?').run(now, boardId);
		for (const id of deleted) changed.delete(id);
		return {
			version: board.version + 1,
			items: getBoardItems(db, boardId, [...changed]),
			deleted: [...deleted],
			reverted: [...reverted],
			skipped: [...skipped].filter((id) => !reverted.has(id))
		};
	})();

	publishServerEvent(userId, {
		type: 'board.updated',
		conversationId: board.conversation_id,
		boardId,
		version: result.version,
		items: result.items,
		deleted: result.deleted,
		turnId: null
	});
	return { reverted: result.reverted, skipped: result.skipped };
}
