import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ServerEvent } from '$lib/types.js';

vi.resetModules();
process.env.DATABASE_PATH = ':memory:';
process.env.APP_SECRET = 'test-secret-test-secret';

const { getDb, closeDb } = await import('../db/index.js');
const { createConversation } = await import('../db/repo/conversations.js');
const { subscribeServerEvents } = await import('../events/bus.js');
const { ensureBoard, getBoard, getItemHtml, getItemRow, listBoardItems } =
	await import('./repo.js');
const { applyOps, revertTurns, BoardOpError } = await import('./service.js');
type BoardOp = import('$lib/boards/ops.js').BoardOp;

const USER = 'u1';
let boardId: string;
let events: ServerEvent[];
let unsubscribe = () => {};
const listen = () => {
	unsubscribe = subscribeServerEvents(USER, (_u, e) => events.push(e));
};
afterEach(() => unsubscribe());

function seed() {
	closeDb();
	const db = getDb();
	db.prepare(
		'INSERT INTO "user" (id, name, email, emailVerified, createdAt, updatedAt, role) VALUES (?, ?, ?, 0, 0, 0, ?)'
	).run(USER, 'A', 'a@example.com', 'user');
	const conv = createConversation(db, USER, { title: 'c' });
	boardId = ensureBoard(db, conv.id).id;
}

const user = { kind: 'user' } as const;
const ai = (turnId: string, signal?: AbortSignal) => ({ kind: 'ai', turnId, signal }) as const;
const apply = (ops: BoardOp[], actor: Parameters<typeof applyOps>[4] = user) =>
	applyOps(getDb(), USER, boardId, ops, actor);
const item = (id: string) => listBoardItems(getDb(), boardId).find((i) => i.id === id);

describe('applyOps', () => {
	beforeEach(() => {
		seed();
		events = [];
		listen();
	});

	it('bumps the board version once and publishes one board.updated per call', () => {
		const r = apply([
			{ op: 'add', type: 'note', x: 0, y: 0, props: { text: 'a' } },
			{ op: 'add', type: 'note', x: 300, y: 0 }
		]);
		expect(r.version).toBe(1);
		expect(r.created).toEqual(['n1', 'n2']);
		expect(getBoard(getDb(), boardId)!.version).toBe(1);
		const updates = events.filter((e) => e.type === 'board.updated');
		expect(updates).toHaveLength(1);
		expect(updates[0]).toMatchObject({ version: 1, deleted: [], turnId: null });
		expect(apply([{ op: 'update', id: 'n1', x: 10 }]).version).toBe(2);
		expect(events).toHaveLength(2);
	});

	it('rolls back the whole batch when one op is invalid', () => {
		expect(() =>
			apply([
				{ op: 'add', id: 'ok', type: 'note', x: 0, y: 0 },
				{ op: 'update', id: 'missing', x: 1 }
			])
		).toThrow(BoardOpError);
		expect(listBoardItems(getDb(), boardId)).toHaveLength(0);
		expect(getBoard(getDb(), boardId)!.version).toBe(0);
		expect(events).toHaveLength(0);
	});

	it('names bad props, duplicate ids and the item limit', () => {
		expect(() =>
			apply([{ op: 'add', type: 'note', x: 0, y: 0, props: { color: 'tartan' } }])
		).toThrow(/color/);
		apply([{ op: 'add', id: 'a', type: 'note', x: 0, y: 0 }]);
		expect(() => apply([{ op: 'add', id: 'a', type: 'note', x: 0, y: 0 }])).toThrow(
			'id a is already used'
		);
		const many: BoardOp[] = Array.from({ length: 200 }, () => ({
			op: 'add',
			type: 'note',
			x: 0,
			y: 0
		}));
		for (let i = 0; i < 9; i++) apply(many);
		expect(() => apply(many)).toThrow(/at most 2000 items/);
		expect(listBoardItems(getDb(), boardId)).toHaveLength(1801);
	});

	it('rejects a parent that is missing, deleted or not a frame', () => {
		apply([
			{ op: 'add', id: 'f', type: 'frame', x: 0, y: 0 },
			{ op: 'add', id: 'n', type: 'note', x: 0, y: 0 }
		]);
		expect(() => apply([{ op: 'add', type: 'note', x: 0, y: 0, parentId: 'nope' }])).toThrow(
			'frame nope does not exist'
		);
		expect(() => apply([{ op: 'update', id: 'n', parentId: 'n' }])).toThrow(/own frame/);
		apply([{ op: 'add', id: 'm', type: 'note', x: 0, y: 0 }]);
		expect(() => apply([{ op: 'update', id: 'm', parentId: 'n' }])).toThrow(
			'n is a note, not a frame'
		);
		apply([{ op: 'delete', id: 'f' }]);
		expect(() => apply([{ op: 'update', id: 'n', parentId: 'f' }])).toThrow(
			'frame f does not exist'
		);
	});

	it('marks AI changes and clears the mark when the user edits the item', () => {
		apply([{ op: 'add', id: 'n', type: 'note', x: 0, y: 0 }], ai('turn1'));
		expect(item('n')).toMatchObject({ createdBy: 'ai', aiTurnId: 'turn1' });
		expect(events.at(-1)).toMatchObject({ turnId: 'turn1' });
		apply([{ op: 'update', id: 'n', props: { text: 'mine' } }]);
		expect(item('n')).toMatchObject({ aiTurnId: null, props: { text: 'mine', color: 'yellow' } });
	});

	it('refuses AI writes once the turn is aborted', () => {
		const ctrl = new AbortController();
		ctrl.abort();
		expect(() => apply([{ op: 'add', type: 'note', x: 0, y: 0 }], ai('t', ctrl.signal))).toThrow(
			'turn superseded'
		);
	});

	it('moves a frame with its children', () => {
		apply([
			{ op: 'add', id: 'f', type: 'frame', x: 0, y: 0 },
			{ op: 'add', id: 'c', type: 'note', x: 20, y: 30, parentId: 'f' },
			{ op: 'add', id: 'free', type: 'note', x: 900, y: 900 }
		]);
		const r = apply([{ op: 'update', id: 'f', x: 100, y: 50 }]);
		expect(item('c')).toMatchObject({ x: 120, y: 80 });
		expect(item('free')).toMatchObject({ x: 900, y: 900 });
		expect(r.items.map((i) => i.id).sort()).toEqual(['c', 'f']);
	});

	it('deleting a frame unparents its items, or takes them along', () => {
		apply([
			{ op: 'add', id: 'f', type: 'frame', x: 0, y: 0 },
			{ op: 'add', id: 'c', type: 'note', x: 20, y: 30, parentId: 'f' }
		]);
		const r = apply([{ op: 'delete', id: 'f' }]);
		expect(r.deleted).toEqual(['f']);
		expect(item('c')).toMatchObject({ parentId: null, x: 20, y: 30 });

		apply([
			{ op: 'add', id: 'g', type: 'frame', x: 0, y: 0 },
			{ op: 'update', id: 'c', parentId: 'g' }
		]);
		const both = apply([{ op: 'delete', id: 'g', withChildren: true }]);
		expect(both.deleted.sort()).toEqual(['c', 'g']);
		expect(listBoardItems(getDb(), boardId)).toHaveLength(0);
	});

	it('restores a deleted item, into its frame if that is still there', () => {
		apply([
			{ op: 'add', id: 'f', type: 'frame', x: 0, y: 0 },
			{ op: 'add', id: 'c', type: 'note', x: 20, y: 30, parentId: 'f' }
		]);
		apply([{ op: 'delete', id: 'c' }]);
		expect(item('c')).toBeUndefined();
		const r = apply([{ op: 'restore', id: 'c' }]);
		expect(r.items.map((i) => i.id)).toEqual(['c']);
		expect(item('c')).toMatchObject({ parentId: 'f' });
		apply([
			{ op: 'delete', id: 'c' },
			{ op: 'delete', id: 'f' }
		]);
		apply([{ op: 'restore', id: 'c' }]);
		expect(item('c')).toMatchObject({ parentId: null });
	});

	it('versions html items', () => {
		apply([{ op: 'add', id: 'p', type: 'html', x: 0, y: 0, html: '<p>one</p>' }]);
		expect(item('p')!.html).toMatchObject({ n: 1, count: 1, summary: 'First version' });
		apply([{ op: 'setHtml', id: 'p', html: '<p>two</p>', summary: 'second' }]);
		expect(item('p')!.html).toMatchObject({ n: 2, count: 2, summary: 'second' });
		expect(getItemHtml(getDb(), boardId, 'p')!.content).toBe('<p>two</p>');
		expect(getItemHtml(getDb(), boardId, 'p', 1)!.content).toBe('<p>one</p>');
		apply([{ op: 'selectVersion', id: 'p', n: 1 }]);
		expect(getItemHtml(getDb(), boardId, 'p')!.content).toBe('<p>one</p>');
		apply([{ op: 'add', id: 'n', type: 'note', x: 0, y: 0 }]);
		expect(() => apply([{ op: 'setHtml', id: 'n', html: 'x' }])).toThrow(
			'n is a note, not an html item'
		);
		expect(() => apply([{ op: 'selectVersion', id: 'p', n: 9 }])).toThrow('p has no version 9');
	});
});

describe('revertTurns', () => {
	beforeEach(() => {
		seed();
		events = [];
	});

	it('undoes a turn: adds removed, edits and deletes rolled back', () => {
		apply([
			{ op: 'add', id: 'keep', type: 'note', x: 0, y: 0, props: { text: 'before' } },
			{ op: 'add', id: 'gone', type: 'note', x: 300, y: 0 }
		]);
		apply(
			[
				{ op: 'add', id: 'new', type: 'note', x: 600, y: 0 },
				{ op: 'update', id: 'keep', x: 50, props: { text: 'after' } },
				{ op: 'delete', id: 'gone' }
			],
			ai('t1')
		);
		listen();
		const r = revertTurns(getDb(), USER, boardId, ['t1']);
		expect(r.skipped).toEqual([]);
		expect(r.reverted.sort()).toEqual(['gone', 'keep', 'new']);
		expect(item('new')).toBeUndefined();
		expect(item('keep')).toMatchObject({ x: 0, props: { text: 'before' }, aiTurnId: null });
		expect(item('gone')).toBeDefined();
		expect(events).toHaveLength(1);
		expect(events[0]).toMatchObject({ type: 'board.updated', deleted: ['new'], turnId: null });
	});

	it('undoes several calls of one turn on the same item', () => {
		apply([{ op: 'add', id: 'n', type: 'note', x: 0, y: 0 }]);
		apply([{ op: 'update', id: 'n', x: 100 }], ai('t1'));
		apply([{ op: 'update', id: 'n', x: 200 }], ai('t1'));
		apply([{ op: 'add', id: 'p', type: 'html', x: 0, y: 900, html: 'v1' }], ai('t1'));
		apply([{ op: 'setHtml', id: 'p', html: 'v2' }], ai('t1'));
		const r = revertTurns(getDb(), USER, boardId, ['t1']);
		expect(r.skipped).toEqual([]);
		expect(item('n')).toMatchObject({ x: 0 });
		expect(item('p')).toBeUndefined();
	});

	it('skips items the user changed after the turn', () => {
		apply([
			{ op: 'add', id: 'a', type: 'note', x: 0, y: 0 },
			{ op: 'add', id: 'b', type: 'note', x: 300, y: 0 }
		]);
		apply(
			[
				{ op: 'update', id: 'a', x: 10 },
				{ op: 'update', id: 'b', x: 310 }
			],
			ai('t1')
		);
		apply([{ op: 'update', id: 'b', y: 99 }]);
		const r = revertTurns(getDb(), USER, boardId, ['t1']);
		expect(r.reverted).toEqual(['a']);
		expect(r.skipped).toEqual(['b']);
		expect(item('a')).toMatchObject({ x: 0 });
		expect(item('b')).toMatchObject({ x: 310, y: 99 });
	});

	it('reverts turns newest first and logs the revert as user ops', () => {
		apply([{ op: 'add', id: 'n', type: 'note', x: 0, y: 0 }]);
		apply([{ op: 'update', id: 'n', x: 100 }], ai('t1'));
		apply([{ op: 'update', id: 'n', x: 200 }], ai('t2'));
		revertTurns(getDb(), USER, boardId, ['t1', 't2']);
		expect(item('n')).toMatchObject({ x: 0 });
		const row = getItemRow(getDb(), boardId, 'n')!;
		expect(row.ai_turn_id).toBeNull();
		const userOps = getDb()
			.prepare(
				"SELECT COUNT(*) AS n FROM board_ops WHERE board_id = ? AND turn_id IS NULL AND item_id = 'n'"
			)
			.get(boardId) as { n: number };
		expect(userOps.n).toBe(3); // the add, then one per reverted op
		expect(revertTurns(getDb(), USER, boardId, ['unknown'])).toEqual({ reverted: [], skipped: [] });
	});
});
