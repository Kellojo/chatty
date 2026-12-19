import { describe, expect, it } from 'vitest';
import type { BoardItem, BoardItemType } from '$lib/boards/items.js';
import type { AddOp, UpdateOp } from '$lib/boards/ops.js';
import { contains, overlaps, type Rect } from '$lib/boards/geometry.js';
import { planAdds, specProps, type ItemSpec } from './placement.js';
import { BoardOpError } from './service.js';

function boardItem(
	id: string,
	type: BoardItemType,
	r: Rect,
	parentId: string | null = null
): BoardItem {
	return {
		id,
		type,
		parentId,
		...r,
		rotation: 0,
		z: 0,
		props: {},
		html: null,
		createdBy: 'user',
		aiTurnId: null,
		version: 1,
		updatedAt: 0
	};
}

interface Placed {
	id: string;
	parent: string | null;
	rect: Rect;
}

/** The board after the plan, as rects (frames grown by the update ops). */
function after(items: BoardItem[], plan: ReturnType<typeof planAdds>): Placed[] {
	const out: Placed[] = items.map((i) => ({
		id: i.id,
		parent: i.parentId,
		rect: { x: i.x, y: i.y, w: i.w, h: i.h }
	}));
	plan.ops.forEach((op, k) => {
		if (op.op === 'add') {
			out.push({
				id: op.id ?? `new${k}`,
				parent: op.parentId ?? null,
				rect: { x: op.x, y: op.y, w: op.w!, h: op.h! }
			});
		} else if (op.op === 'update') {
			const f = out.find((p) => p.id === op.id)!;
			f.rect = { ...f.rect, w: op.w ?? f.rect.w, h: op.h ?? f.rect.h };
		}
	});
	return out;
}

/** Every pair overlapping that isn't a frame and its own item. */
function clashes(placed: Placed[], fromIndex = 0): string[] {
	const out: string[] = [];
	for (let i = fromIndex; i < placed.length; i++) {
		for (let j = 0; j < placed.length; j++) {
			if (i === j || (j >= fromIndex && j < i)) continue;
			const a = placed[i];
			const b = placed[j];
			if (a.parent === b.id || b.parent === a.id) continue;
			if (overlaps(a.rect, b.rect)) out.push(`${a.id}×${b.id}`);
		}
	}
	return out;
}

function rng(seed: number) {
	return () => {
		seed = (seed * 1664525 + 1013904223) % 4294967296;
		return seed / 4294967296;
	};
}

describe('planAdds', () => {
	it('places items with no geometry without overlapping the board or each other', () => {
		for (let seed = 1; seed <= 25; seed++) {
			const rand = rng(seed);
			const items: BoardItem[] = [];
			for (let i = 0; i < 12; i++) {
				const type = rand() < 0.2 ? 'frame' : 'note';
				items.push(
					boardItem(`e${i}`, type, {
						x: Math.round(rand() * 2000 - 500),
						y: Math.round(rand() * 1500 - 300),
						w: 100 + Math.round(rand() * 500),
						h: 80 + Math.round(rand() * 400)
					})
				);
			}
			const types: BoardItemType[] = ['note', 'text', 'image', 'html', 'frame'];
			const specs: ItemSpec[] = Array.from({ length: 10 }, (_, i) => ({
				type: types[i % types.length],
				text: i % 5 < 2 ? 'word '.repeat(Math.round(rand() * 60)) : undefined
			}));
			const plan = planAdds(items, specs);
			expect(plan.ops.every((op) => op.op === 'add')).toBe(true);
			expect(clashes(after(items, plan), items.length), `seed ${seed}`).toEqual([]);
		}
	});

	it('keeps clear of frame titles above frames', () => {
		const items = [boardItem('f', 'frame', { x: 0, y: 200, w: 400, h: 300 })];
		const plan = planAdds(items, [{ type: 'note' }], { anchor: { x: 0, y: 0 } });
		const op = plan.ops[0] as AddOp;
		// A 150px note at y=0 would end at 150, into the frame's 32px title strip at 168..200.
		expect(op.y + op.h! <= 200 - 32 || op.x >= 400).toBe(true);
	});

	it('grids items into an existing frame and grows it', () => {
		const items = [
			boardItem('f', 'frame', { x: 0, y: 0, w: 500, h: 220 }),
			boardItem('in', 'note', { x: 24, y: 24, w: 200, h: 150 }, 'f'),
			boardItem('below', 'note', { x: 0, y: 300, w: 200, h: 150 })
		];
		const plan = planAdds(items, [
			{ type: 'note', parent: 'f' },
			{ type: 'note', parent: 'f' },
			{ type: 'note' }
		]);
		const adds = plan.ops.filter((o): o is AddOp => o.op === 'add');
		expect(adds[0]).toMatchObject({ parentId: 'f', x: 248, y: 24 });
		const grow = plan.ops.find((o): o is UpdateOp => o.op === 'update');
		expect(grow).toMatchObject({ id: 'f' });
		const placed = after(items, plan);
		const frame = placed.find((p) => p.id === 'f')!.rect;
		for (const a of adds.slice(0, 2))
			expect(contains(frame, { x: a.x, y: a.y, w: a.w!, h: a.h! })).toBe(true);
		expect(clashes(placed.filter((p) => p.id !== 'f'))).toEqual([]);
	});

	it('creates a frame with its children in one call, at its final size', () => {
		const items = [boardItem('x', 'note', { x: 0, y: 0, w: 200, h: 150 })];
		const plan = planAdds(items, [
			{ type: 'html', parent: 'days', title: 'Day 1' },
			{ id: 'days', type: 'frame', title: 'Days' },
			{ type: 'html', parent: 'days', title: 'Day 2' },
			{ type: 'html', parent: 'days', title: 'Day 3' }
		]);
		// The frame is added before the items that go in it.
		expect(plan.ops[0]).toMatchObject({ op: 'add', id: 'days', type: 'frame' });
		expect(plan.specIndex).toEqual([1, 0, 2, 3]);
		const placed = after(items, plan);
		const frame = placed.find((p) => p.id === 'days')!.rect;
		for (const p of placed.filter((p) => p.parent === 'days'))
			expect(contains(frame, p.rect)).toBe(true);
		expect(clashes(placed)).toEqual([]);
		expect(overlaps({ ...frame, y: frame.y - 32, h: frame.h + 32 }, items[0], 0)).toBe(false);
	});

	it('honours explicit positions, and auto-placed items avoid them', () => {
		const plan = planAdds([], [{ type: 'note' }, { type: 'note', x: 0, y: 0 }]);
		const [auto, fixed] = plan.ops as AddOp[];
		expect(fixed).toMatchObject({ x: 0, y: 0 });
		expect(
			overlaps({ x: auto.x, y: auto.y, w: auto.w!, h: auto.h! }, { x: 0, y: 0, w: 200, h: 150 })
		).toBe(false);
	});

	it('sizes notes by their text and arrows by their points', () => {
		const plan = planAdds(
			[],
			[
				{ type: 'note', text: 'short' },
				{ type: 'note', text: 'a much longer note '.repeat(30) },
				{
					type: 'arrow',
					points: [
						[100, 100],
						[300, 50]
					],
					text: 'next'
				}
			]
		);
		const [short, long, arrow] = plan.ops as AddOp[];
		expect(short.h).toBe(150);
		expect(long.h).toBeGreaterThan(150);
		expect(arrow).toMatchObject({
			x: 100,
			y: 50,
			w: 200,
			h: 50,
			props: {
				label: 'next',
				points: [
					[0, 50],
					[200, 0]
				]
			}
		});
	});

	it('rejects parents that are missing or not frames, and nested frames', () => {
		const items = [
			boardItem('n', 'note', { x: 0, y: 0, w: 10, h: 10 }),
			boardItem('f', 'frame', { x: 0, y: 0, w: 10, h: 10 })
		];
		expect(() => planAdds(items, [{ type: 'note', parent: 'zz' }])).toThrow(
			'frame zz does not exist'
		);
		expect(() => planAdds(items, [{ type: 'note', parent: 'n' }])).toThrow(
			'n is a note, not a frame'
		);
		expect(() => planAdds(items, [{ type: 'frame', parent: 'f' }])).toThrow(BoardOpError);
		expect(() => planAdds(items, [{ type: 'note', html: '<p>' }])).toThrow(/only html items/);
	});
});

describe('specProps', () => {
	it('maps fields per type and names ones the type lacks', () => {
		expect(specProps('note', 'n1', { text: 'hi', color: 'pink' })).toEqual({
			text: 'hi',
			color: 'pink'
		});
		expect(specProps('arrow', 'a1', { text: 'go' })).toEqual({ label: 'go' });
		expect(() => specProps('html', 'p1', { color: 'pink' })).toThrow('p1: a html has no "color"');
	});
});
