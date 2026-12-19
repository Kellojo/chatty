import { describe, expect, it } from 'vitest';
import {
	arrange,
	boundsOf,
	contains,
	estimateTextSize,
	findFreeSpot,
	gridInFrame,
	growToFit,
	overlaps,
	type Rect
} from './geometry.js';

const rect = (x: number, y: number, w = 100, h = 100): Rect => ({ x, y, w, h });

describe('overlaps / contains / boundsOf', () => {
	it('treats touching edges as apart, and a gap as overlap', () => {
		expect(overlaps(rect(0, 0), rect(50, 50))).toBe(true);
		expect(overlaps(rect(0, 0), rect(100, 0))).toBe(false);
		expect(overlaps(rect(0, 0), rect(110, 0), 20)).toBe(true);
	});

	it('contains and bounds', () => {
		expect(contains(rect(0, 0, 200, 200), rect(10, 10))).toBe(true);
		expect(contains(rect(0, 0, 200, 200), rect(150, 10))).toBe(false);
		expect(boundsOf([])).toBeNull();
		expect(boundsOf([rect(0, 0), rect(200, 50, 10, 10)])).toEqual({ x: 0, y: 0, w: 210, h: 100 });
	});
});

describe('findFreeSpot', () => {
	it('uses the anchor when it is free, or the origin on an empty board', () => {
		expect(findFreeSpot([], 100, 100)).toEqual({ x: 0, y: 0 });
		expect(findFreeSpot([rect(0, 0)], 50, 50, { x: 500, y: 500 })).toEqual({ x: 500, y: 500 });
	});

	it('never overlaps what is there, keeping the gap', () => {
		const occupied = [rect(0, 0, 300, 200), rect(340, 0, 200, 200), rect(0, 240, 600, 100)];
		for (const [w, h] of [
			[100, 100],
			[400, 300],
			[20, 600]
		]) {
			const spot = findFreeSpot(occupied, w, h);
			for (const o of occupied) expect(overlaps({ ...spot, w, h }, o, 40)).toBe(false);
		}
	});
});

describe('gridInFrame', () => {
	it('fills cells left to right inside the frame, skipping taken cells', () => {
		const frame = rect(0, 0, 500, 300);
		const cells = gridInFrame(frame, [], 3, 100, 100);
		expect(cells).toEqual([
			{ x: 24, y: 24 },
			{ x: 148, y: 24 },
			{ x: 272, y: 24 }
		]);
		const taken = gridInFrame(frame, [rect(24, 24)], 1, 100, 100);
		expect(taken[0]).toEqual({ x: 148, y: 24 });
	});

	it('continues below the frame when it is full', () => {
		const cells = gridInFrame(rect(0, 0, 200, 150), [], 3, 100, 100);
		expect(cells.map((c) => c.y)).toEqual([24, 148, 272]);
	});
});

describe('growToFit', () => {
	it('grows but never shrinks', () => {
		expect(growToFit(rect(0, 0, 200, 200), [rect(150, 150)])).toEqual({
			x: 0,
			y: 0,
			w: 274,
			h: 274
		});
		expect(growToFit(rect(0, 0, 500, 500), [rect(10, 10)])).toEqual(rect(0, 0, 500, 500));
		expect(growToFit(rect(0, 0, 50, 50), [])).toEqual(rect(0, 0, 50, 50));
	});
});

describe('arrange', () => {
	const rs = [rect(0, 0, 100, 50), rect(500, 500, 200, 80), rect(-40, 9, 60, 60)];
	it('rows and columns keep sizes and gaps', () => {
		expect(arrange(rs, 'row', { x: 0, y: 0 }, 10)).toEqual([
			{ x: 0, y: 0 },
			{ x: 110, y: 0 },
			{ x: 320, y: 0 }
		]);
		expect(arrange(rs, 'column', { x: 5, y: 5 }, 10)).toEqual([
			{ x: 5, y: 5 },
			{ x: 5, y: 65 },
			{ x: 5, y: 155 }
		]);
	});

	it('grids without overlaps', () => {
		const pos = arrange(rs, 'grid', { x: 0, y: 0 }, 10);
		const placed = pos.map((p, i) => ({ ...p, w: rs[i].w, h: rs[i].h }));
		for (let i = 0; i < placed.length; i++)
			for (let j = i + 1; j < placed.length; j++)
				expect(overlaps(placed[i], placed[j])).toBe(false);
	});
});

describe('estimateTextSize', () => {
	it('wraps words to the width and counts paragraphs', () => {
		const one = estimateTextSize('hello', 10, 1000);
		expect(one).toEqual({ w: 25, h: 14 });
		const wrapped = estimateTextSize('aaaa bbbb cccc', 10, 50); // 10 chars per line
		expect(wrapped.h).toBe(28);
		expect(wrapped.w).toBeLessThanOrEqual(50);
		expect(estimateTextSize('a\nb\nc', 10, 100).h).toBe(42);
	});
});
