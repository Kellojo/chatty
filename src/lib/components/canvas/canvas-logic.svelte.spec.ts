import { describe, expect, it, vi } from 'vitest';
import type { BoardItem, BoardSnapshot } from '$lib/boards/items.js';
import type { BoardOp } from '$lib/boards/ops.js';
import { BoardStore, type CommitResult } from './board-store.svelte.js';
import { blockEdgeSwipe } from './edge-swipe.js';
import { alignRects, resizeRect, snapMove } from './canvas-geometry.js';
import { fileName } from './export-image.js';
import { History, invertOps, redoOps } from './history.svelte.js';
import { commandFor } from './keyboard.js';
import { Viewport } from './viewport.svelte.js';

function item(id: string, over: Partial<BoardItem> = {}): BoardItem {
	return {
		id,
		type: 'note',
		parentId: null,
		x: 0,
		y: 0,
		w: 200,
		h: 150,
		rotation: 0,
		z: 1,
		props: { text: id, color: 'yellow' },
		html: null,
		createdBy: 'user',
		aiTurnId: null,
		version: 1,
		updatedAt: 0,
		...over
	};
}

const snap = (items: BoardItem[], version = 1): BoardSnapshot => ({
	id: 'b1',
	conversationId: 'c1',
	version,
	preset: 'blank',
	items
});

/** A fake ops endpoint that applies ops to the given rows and bumps versions like the server. */
function fakeServer(rows: Map<string, BoardItem>, start = 1) {
	let version = start;
	const calls: BoardOp[][] = [];
	const graveyard = new Map<string, BoardItem>();
	const fetcher = vi.fn(async (_url: unknown, init?: RequestInit) => {
		const { ops } = JSON.parse(String(init?.body)) as { ops: BoardOp[] };
		calls.push(ops);
		const items: BoardItem[] = [];
		const deleted: string[] = [];
		const created: string[] = [];
		for (const op of ops) {
			if (op.op === 'update') {
				const r = rows.get(op.id)!;
				const next = {
					...r,
					...(op.x !== undefined && { x: op.x }),
					...(op.y !== undefined && { y: op.y }),
					...(op.parentId !== undefined && { parentId: op.parentId }),
					props: { ...r.props, ...op.props },
					version: r.version + 1
				};
				rows.set(op.id, next);
				items.push(next);
			} else if (op.op === 'delete') {
				graveyard.set(op.id, rows.get(op.id)!);
				rows.delete(op.id);
				deleted.push(op.id);
			} else if (op.op === 'restore') {
				const r = { ...graveyard.get(op.id)!, version: graveyard.get(op.id)!.version + 2 };
				rows.set(op.id, r);
				items.push(r);
			} else if (op.op === 'add') {
				const r = item(op.id!, { x: op.x, y: op.y, props: op.props ?? {} });
				rows.set(op.id!, r);
				items.push(r);
				created.push(op.id!);
			}
		}
		version++;
		const body: CommitResult = { version, items, deleted, created };
		return new Response(JSON.stringify(body), { status: 200 });
	});
	return { fetcher: fetcher as unknown as typeof fetch, calls, bump: () => ++version };
}

describe('Viewport', () => {
	it('keeps the point under the cursor fixed when zooming', () => {
		const v = new Viewport();
		v.width = 1000;
		v.height = 800;
		v.x = 120;
		v.y = -40;
		v.z = 0.8;
		const before = v.toWorld(300, 250);
		v.zoomAt(300, 250, 1.7);
		const after = v.toWorld(300, 250);
		expect(after.x).toBeCloseTo(before.x, 6);
		expect(after.y).toBeCloseTo(before.y, 6);
		expect(v.z).toBeCloseTo(1.36, 6);
	});

	it('clamps zoom to 10%–400%', () => {
		const v = new Viewport();
		v.zoomAt(0, 0, 100);
		expect(v.z).toBe(4);
		v.zoomAt(0, 0, 0.0001);
		expect(v.z).toBe(0.1);
	});

	it('round-trips screen and board coordinates', () => {
		const v = new Viewport();
		v.x = 33;
		v.y = 71;
		v.z = 2.5;
		const s = v.toScreen(10, -20);
		expect(v.toWorld(s.x, s.y)).toEqual({ x: 10, y: -20 });
	});

	it('fits a rect inside the area left free by chrome', () => {
		const v = new Viewport();
		v.width = 1000;
		v.height = 800;
		const insets = { top: 64, right: 24, bottom: 120, left: 64 };
		v.zoomTo({ x: 500, y: 500, w: 400, h: 300 }, { insets, padding: 0 });
		const tl = v.toScreen(500, 500);
		const br = v.toScreen(900, 800);
		expect(tl.x).toBeGreaterThanOrEqual(64 - 1e-6);
		expect(tl.y).toBeGreaterThanOrEqual(64 - 1e-6);
		expect(br.x).toBeLessThanOrEqual(1000 - 24 + 1e-6);
		expect(br.y).toBeLessThanOrEqual(800 - 120 + 1e-6);
		expect(v.z).toBe(1); // Never zooms in past 100% by default.
	});
});

describe('canvas geometry', () => {
	it('snaps a moving rect to a nearby edge', () => {
		const r = snapMove(
			{ x: 0, y: 0, w: 100, h: 100 },
			296,
			0,
			[{ x: 400, y: 300, w: 50, h: 50 }],
			6
		);
		expect(r.dx).toBe(300); // right edge 396 → 400
		expect(r.guides.x).toEqual([400]);
		expect(r.guides.y).toEqual([]);
	});

	it('resizes from the top-left handle keeping the bottom-right corner', () => {
		const r = resizeRect({ x: 10, y: 10, w: 100, h: 100 }, 'nw', 20, 30, { w: 20, h: 20 });
		expect(r).toEqual({ x: 30, y: 40, w: 80, h: 70 });
	});

	it('aligns edges and centres, and evens out gaps', () => {
		const rects = [
			{ x: 0, y: 0, w: 100, h: 50 },
			{ x: 300, y: 20, w: 100, h: 10 },
			{ x: 110, y: 90, w: 50, h: 10 }
		];
		expect(alignRects(rects, 'right').map((p) => p.x)).toEqual([300, 300, 350]);
		expect(alignRects(rects, 'centerY').map((p) => p.y)).toEqual([25, 45, 45]);
		// 400 wide, 250 of it items: two gaps of 75.
		expect(alignRects(rects, 'spaceX')).toEqual([
			{ x: 0, y: 0 },
			{ x: 300, y: 20 },
			{ x: 175, y: 90 }
		]);
	});
});

describe('history inverse ops', () => {
	it('inverts add, update and delete, newest first', () => {
		const a = item('a', { x: 5, y: 6, props: { text: 'old', color: 'pink' } });
		const before = new Map<string, BoardItem | undefined>([
			['a', a],
			['n', undefined]
		]);
		const ops: BoardOp[] = [
			{ op: 'add', id: 'n', type: 'note', x: 0, y: 0 },
			{ op: 'update', id: 'a', x: 50, props: { text: 'new' } }
		];
		expect(invertOps(ops, before)).toEqual([
			{ op: 'update', id: 'a', x: 5, props: { text: 'old' } },
			{ op: 'delete', id: 'n' }
		]);
		expect(invertOps([{ op: 'delete', id: 'a' }], before)).toEqual([{ op: 'restore', id: 'a' }]);
	});

	it('undoes a change of stacking order', () => {
		expect(
			invertOps([{ op: 'update', id: 'a', order: 'front' }], new Map([['a', item('a', { z: 3 })]]))
		).toEqual([{ op: 'update', id: 'a', z: 3 }]);
	});

	it('puts children back into a deleted frame', () => {
		const frame = item('f', { type: 'frame' });
		const child = item('c', { parentId: 'f' });
		const before = new Map([
			['f', frame],
			['c', child]
		]);
		expect(invertOps([{ op: 'delete', id: 'f' }], before)).toEqual([
			{ op: 'restore', id: 'f' },
			{ op: 'update', id: 'c', parentId: 'f' }
		]);
	});

	it('redoes an add as a restore, and cannot undo new HTML', () => {
		expect(redoOps([{ op: 'add', id: 'n', type: 'note', x: 0, y: 0 }])).toEqual([
			{ op: 'restore', id: 'n' }
		]);
		expect(invertOps([{ op: 'setHtml', id: 'h', html: '<p>' }], new Map())).toBeNull();
	});

	it('undoes and redoes through the store', async () => {
		const rows = new Map([['a', item('a', { x: 0 })]]);
		const server = fakeServer(rows);
		const store = new BoardStore(snap([...rows.values()]), { fetch: server.fetcher });
		const history = new History(store);
		await history.run([{ op: 'update', id: 'a', x: 100 }]);
		expect(store.get('a')?.x).toBe(100);
		expect(await history.undo()).toBe(true);
		expect(store.get('a')?.x).toBe(0);
		expect(server.calls.at(-1)).toEqual([{ op: 'update', id: 'a', x: 0 }]);
		expect(await history.redo()).toBe(true);
		expect(store.get('a')?.x).toBe(100);
	});

	it('skips a step when someone else changed the item since', async () => {
		const rows = new Map([['a', item('a')]]);
		const server = fakeServer(rows);
		const notes: string[] = [];
		const store = new BoardStore(snap([...rows.values()]), { fetch: server.fetcher });
		const history = new History(store, (m) => notes.push(m));
		await history.run([{ op: 'update', id: 'a', x: 100 }]);
		// The AI moves it (board version 3, item version 3).
		const v = server.bump();
		store.applyEvent({
			boardId: 'b1',
			version: v,
			items: [{ ...store.get('a')!, x: 400, version: 3, aiTurnId: 't1' }],
			deleted: [],
			turnId: 't1'
		});
		const calls = server.calls.length;
		expect(await history.undo()).toBe(false);
		expect(store.get('a')?.x).toBe(400);
		expect(server.calls.length).toBe(calls);
		expect(notes[0]).toMatch(/Skipped undo/);
	});
});

describe('keyboard', () => {
	it('knows brackets typed plainly or with AltGr, and leaves browser shortcuts alone', () => {
		const press = (init: KeyboardEventInit) => commandFor(new KeyboardEvent('keydown', init));
		expect(press({ key: ']' })).toEqual({ kind: 'order', to: 'front' });
		expect(press({ key: '[', ctrlKey: true, altKey: true })).toEqual({ kind: 'order', to: 'back' });
		expect(press({ key: '[', metaKey: true })).toBeNull();
		expect(press({ key: 'c', ctrlKey: true })).toBeNull();
		expect(press({ key: '"', code: 'Digit2', shiftKey: true })).toEqual({ kind: 'zoomSelection' });
	});
});

describe('exported file names', () => {
	it('drops characters file systems refuse and sets the extension', () => {
		expect(fileName('Sign up: v2/3', 'image/png')).toBe('Sign up v2 3.png');
		expect(fileName('photo.jpeg', 'image/webp')).toBe('photo.webp');
		expect(fileName('??', 'text/html;charset=utf-8')).toBe('canvas.html');
	});
});

describe('blockEdgeSwipe', () => {
	it('cancels touches at the screen edges, except on controls', () => {
		const root = document.createElement('div');
		const button = document.createElement('button');
		root.append(button);
		document.body.append(root);
		const off = blockEdgeSwipe(root);
		const blocked = (target: Element, clientX: number) => {
			const touch = new Touch({ identifier: 1, target, clientX, clientY: 100 });
			return !target.dispatchEvent(
				new TouchEvent('touchstart', { bubbles: true, cancelable: true, touches: [touch] })
			);
		};
		expect(blocked(root, 5)).toBe(true);
		expect(blocked(root, window.innerWidth - 5)).toBe(true);
		expect(blocked(root, window.innerWidth / 2)).toBe(false);
		expect(blocked(button, 5)).toBe(false);
		off();
		expect(blocked(root, 5)).toBe(false);
		root.remove();
	});
});

describe('board store events', () => {
	it('catches up on missed changes, and stays quiet when it cannot', async () => {
		const onError = vi.fn();
		const fetcher = vi
			.fn()
			.mockResolvedValueOnce(new Response(JSON.stringify(snap([item('a'), item('b')], 4))))
			.mockRejectedValueOnce(new Error('offline'));
		const store = new BoardStore(snap([item('a')], 1), { fetch: fetcher, onError });
		await store.catchUp();
		expect(store.list.map((i) => i.id)).toEqual(['a', 'b']);
		await store.catchUp();
		expect(store.version).toBe(4);
		expect(onError).not.toHaveBeenCalled();
	});

	const event = (
		version: number,
		items: BoardItem[],
		deleted: string[] = [],
		turnId: string | null = null
	) => ({
		boardId: 'b1',
		version,
		items,
		deleted,
		turnId
	});

	it('applies the next version and ignores ones it has', () => {
		const store = new BoardStore(snap([item('a')], 5), {
			fetch: vi.fn() as unknown as typeof fetch
		});
		expect(store.applyEvent(event(5, [item('a', { x: 9, version: 2 })]))).toBe('ignored');
		expect(store.get('a')?.x).toBe(0);
		expect(store.applyEvent(event(6, [item('b')], ['a']))).toBe('applied');
		expect(store.version).toBe(6);
		expect(store.get('a')).toBeUndefined();
		expect(store.get('b')).toBeDefined();
		expect(store.applyEvent({ ...event(7, []), boardId: 'other' })).toBe('ignored');
	});

	it('refetches the board on a version gap', async () => {
		const fetcher = vi.fn(
			async () => new Response(JSON.stringify(snap([item('z')], 9)), { status: 200 })
		);
		const store = new BoardStore(snap([item('a')], 5), {
			fetch: fetcher as unknown as typeof fetch
		});
		expect(store.applyEvent(event(8, [item('q')]))).toBe('refetch');
		expect(store.get('q')).toBeUndefined();
		await vi.waitFor(() => expect(store.version).toBe(9));
		expect(fetcher).toHaveBeenCalledWith('/api/boards/b1');
		expect(store.get('z')).toBeDefined();
		expect(store.get('a')).toBeUndefined();
	});

	it('tracks what an AI turn changed and marks new items fresh', () => {
		const store = new BoardStore(snap([item('a')], 1), {
			fetch: vi.fn() as unknown as typeof fetch
		});
		expect(store.hasTurnChanges('t1')).toBe(false);
		store.applyEvent(event(2, [item('n', { aiTurnId: 't1' })], [], 't1'));
		expect(store.hasTurnChanges('t1')).toBe(true);
		expect(store.turnIds('t1')).toEqual(['n']);
		expect(store.fresh.has('n')).toBe(true);
		expect(store.lastTurnId).toBe('t1');
	});

	it('shows edits at once and refetches when a save fails', async () => {
		let calls = 0;
		const fetcher = vi.fn(async (url: string) => {
			calls++;
			if (url.endsWith('/ops'))
				return new Response(JSON.stringify({ message: 'nope' }), { status: 400 });
			return new Response(JSON.stringify(snap([item('a')], 1)), { status: 200 });
		});
		const errors: string[] = [];
		const store = new BoardStore(snap([item('a')], 1), {
			fetch: fetcher as unknown as typeof fetch,
			onError: (m) => errors.push(m)
		});
		const done = store.commit([{ op: 'update', id: 'a', x: 50 }]);
		expect(store.get('a')?.x).toBe(50);
		expect(await done).toBeNull();
		expect(errors[0]).toMatch(/nope/);
		expect(calls).toBe(2);
		expect(store.get('a')?.x).toBe(0);
	});
});
