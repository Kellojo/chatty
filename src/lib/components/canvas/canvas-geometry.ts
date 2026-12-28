// Editor-side geometry for the canvas: snapping, resize handles, frame hit-tests, arrow points and
// reading order. Pure (no DOM, no state) so it is unit-testable; shared board geometry lives in
// $lib/boards/geometry.ts.
import type { BoardItem } from '$lib/boards/items.js';
import { boundsOf, contains, type Rect } from '$lib/boards/geometry.js';

export type Handle = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';
export const HANDLES: readonly Handle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];

export const rectOf = (i: Pick<BoardItem, 'x' | 'y' | 'w' | 'h'>): Rect => ({
	x: i.x,
	y: i.y,
	w: i.w,
	h: i.h
});

/** Alignment lines drawn while snapping, in board coordinates. */
export interface SnapGuides {
	x: number[];
	y: number[];
}

/**
 * Snaps a moving rect's left/centre/right (and top/middle/bottom) to the same lines of `others`
 * when within `threshold`. Returns the corrected offset and the lines it snapped to.
 */
export function snapMove(
	moving: Rect,
	dx: number,
	dy: number,
	others: readonly Rect[],
	threshold: number
): { dx: number; dy: number; guides: SnapGuides } {
	const xs = (r: Rect) => [r.x, r.x + r.w / 2, r.x + r.w];
	const ys = (r: Rect) => [r.y, r.y + r.h / 2, r.y + r.h];
	const moved = { ...moving, x: moving.x + dx, y: moving.y + dy };
	let bestX: { d: number; line: number } | null = null;
	let bestY: { d: number; line: number } | null = null;
	for (const o of others) {
		for (const a of xs(moved))
			for (const b of xs(o)) {
				const d = b - a;
				if (Math.abs(d) <= threshold && (!bestX || Math.abs(d) < Math.abs(bestX.d)))
					bestX = { d, line: b };
			}
		for (const a of ys(moved))
			for (const b of ys(o)) {
				const d = b - a;
				if (Math.abs(d) <= threshold && (!bestY || Math.abs(d) < Math.abs(bestY.d)))
					bestY = { d, line: b };
			}
	}
	return {
		dx: dx + (bestX?.d ?? 0),
		dy: dy + (bestY?.d ?? 0),
		guides: { x: bestX ? [bestX.line] : [], y: bestY ? [bestY.line] : [] }
	};
}

/** The rect after dragging `handle` by dx/dy, kept at least `min` in size (and to `aspect` if set). */
export function resizeRect(
	start: Rect,
	handle: Handle,
	dx: number,
	dy: number,
	min: { w: number; h: number },
	aspect?: number
): Rect {
	let { x, y, w, h } = start;
	if (handle.includes('e')) w = start.w + dx;
	if (handle.includes('w')) w = start.w - dx;
	if (handle.includes('s')) h = start.h + dy;
	if (handle.includes('n')) h = start.h - dy;
	w = Math.max(min.w, w);
	h = Math.max(min.h, h);
	if (aspect && aspect > 0) {
		const horizontal = handle === 'e' || handle === 'w';
		const vertical = handle === 'n' || handle === 's';
		if (horizontal) h = Math.max(min.h, w / aspect);
		else if (vertical) w = Math.max(min.w, h * aspect);
		else if (w / start.w > h / start.h) h = Math.max(min.h, w / aspect);
		else w = Math.max(min.w, h * aspect);
	}
	if (handle.includes('w')) x = start.x + start.w - w;
	if (handle.includes('n')) y = start.y + start.h - h;
	return { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) };
}

/**
 * The frame an item dropped at `r` belongs to: the topmost frame containing the item's centre
 * near its top (so a tall item hanging out of a frame still lands in it). `frames` in z order.
 */
export function frameAt(r: Rect, frames: readonly BoardItem[]): string | null {
	const cx = r.x + r.w / 2;
	const cy = r.y + Math.min(r.h / 2, 40);
	for (let i = frames.length - 1; i >= 0; i--) {
		const f = frames[i];
		if (cx > f.x && cx < f.x + f.w && cy > f.y && cy < f.y + f.h) return f.id;
	}
	return null;
}

export type Alignment =
	'left' | 'centerX' | 'right' | 'top' | 'centerY' | 'bottom' | 'spaceX' | 'spaceY';

/**
 * Lines rects up along an edge or the centre of their bounds, or (space*) evens out the gaps
 * between the outermost two. Returns the new top left of each, in the given order.
 */
export function alignRects(rects: readonly Rect[], to: Alignment): Array<{ x: number; y: number }> {
	const b = boundsOf(rects);
	if (!b) return [];
	if (to === 'spaceX' || to === 'spaceY') {
		const [pos, size] = to === 'spaceX' ? (['x', 'w'] as const) : (['y', 'h'] as const);
		const out = rects.map((r) => ({ x: r.x, y: r.y }));
		const order = rects
			.map((_, i) => i)
			.sort((i, j) => rects[i][pos] + rects[i][size] / 2 - (rects[j][pos] + rects[j][size] / 2));
		const gap = (b[size] - rects.reduce((sum, r) => sum + r[size], 0)) / (rects.length - 1);
		let at = b[pos];
		for (const i of order) {
			out[i][pos] = Math.round(at);
			at += rects[i][size] + gap;
		}
		return out;
	}
	return rects.map((r) => {
		switch (to) {
			case 'left':
				return { x: b.x, y: r.y };
			case 'centerX':
				return { x: Math.round(b.x + (b.w - r.w) / 2), y: r.y };
			case 'right':
				return { x: b.x + b.w - r.w, y: r.y };
			case 'top':
				return { x: r.x, y: b.y };
			case 'centerY':
				return { x: r.x, y: Math.round(b.y + (b.h - r.h) / 2) };
			case 'bottom':
				return { x: r.x, y: b.y + b.h - r.h };
		}
	});
}

/** Ids of items fully inside the marquee. */
export function itemsInRect(items: readonly BoardItem[], marquee: Rect): string[] {
	return items.filter((i) => contains(marquee, rectOf(i))).map((i) => i.id);
}

/** Arrow geometry from absolute endpoints: origin at the top left, points relative to it. */
export function arrowFromPoints(abs: ReadonlyArray<readonly [number, number]>): {
	x: number;
	y: number;
	w: number;
	h: number;
	points: Array<[number, number]>;
} {
	const xs = abs.map((p) => p[0]);
	const ys = abs.map((p) => p[1]);
	const x = Math.round(Math.min(...xs));
	const y = Math.round(Math.min(...ys));
	return {
		x,
		y,
		w: Math.max(1, Math.round(Math.max(...xs) - x)),
		h: Math.max(1, Math.round(Math.max(...ys) - y)),
		points: abs.map(([px, py]) => [Math.round(px - x), Math.round(py - y)])
	};
}

/** An arrow item's endpoints in board coordinates. */
export function arrowPoints(item: BoardItem): Array<[number, number]> {
	const pts = Array.isArray(item.props.points)
		? (item.props.points as Array<[number, number]>)
		: [
				[0, 0],
				[item.w, 0]
			];
	return pts.map(([px, py]) => [item.x + px, item.y + py]);
}

/**
 * Tab / screen-reader order: top-level items top-to-bottom, left-to-right (in 40px rows), each
 * frame followed by its children in the same order.
 */
export function readingOrder(items: readonly BoardItem[]): BoardItem[] {
	const byPos = (a: BoardItem, b: BoardItem) =>
		Math.round(a.y / 40) - Math.round(b.y / 40) || a.x - b.x || a.id.localeCompare(b.id);
	const ids = new Set(items.map((i) => i.id));
	const children = new Map<string, BoardItem[]>();
	const top: BoardItem[] = [];
	for (const it of items) {
		if (it.parentId && ids.has(it.parentId)) {
			const list = children.get(it.parentId) ?? [];
			list.push(it);
			children.set(it.parentId, list);
		} else top.push(it);
	}
	const out: BoardItem[] = [];
	for (const it of top.sort(byPos)) {
		out.push(it);
		const kids = children.get(it.id);
		if (kids) out.push(...kids.sort(byPos));
	}
	return out;
}

/** Stacking rank: frames below everything, then by z. Returns id → index. */
export function stackingRanks(items: readonly BoardItem[]): Map<string, number> {
	const sorted = [...items].sort(
		(a, b) =>
			Number(b.type === 'frame') - Number(a.type === 'frame') ||
			a.z - b.z ||
			a.id.localeCompare(b.id)
	);
	return new Map(sorted.map((it, i) => [it.id, i]));
}
