// Pure geometry for the canvas: rects, overlap tests, placement of new items, and a rough text
// size estimate (ported from the whiteboard app's server-side element expansion). No DOM.

export interface Rect {
	x: number;
	y: number;
	w: number;
	h: number;
}

export function overlaps(a: Rect, b: Rect, gap = 0): boolean {
	return a.x < b.x + b.w + gap && a.x + a.w + gap > b.x && a.y < b.y + b.h + gap && a.y + a.h + gap > b.y;
}

export function contains(outer: Rect, inner: Rect): boolean {
	return (
		inner.x >= outer.x &&
		inner.y >= outer.y &&
		inner.x + inner.w <= outer.x + outer.w &&
		inner.y + inner.h <= outer.y + outer.h
	);
}

export function boundsOf(rects: readonly Rect[]): Rect | null {
	if (rects.length === 0) return null;
	let x1 = Infinity;
	let y1 = Infinity;
	let x2 = -Infinity;
	let y2 = -Infinity;
	for (const r of rects) {
		x1 = Math.min(x1, r.x);
		y1 = Math.min(y1, r.y);
		x2 = Math.max(x2, r.x + r.w);
		y2 = Math.max(y2, r.y + r.h);
	}
	return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}

/** Frames draw their title above the rect; reserve that strip when placing around them. */
export const FRAME_LABEL_SPACE = 32;
export const PLACEMENT_GAP = 40;

/**
 * The first free spot for a `w`×`h` item, scanning right of and below `anchor` (default: the top
 * left of the existing content, or the origin). Candidates walk a grid in rings so the result
 * stays near the anchor; it never overlaps `occupied` (with `gap` between).
 */
export function findFreeSpot(
	occupied: readonly Rect[],
	w: number,
	h: number,
	anchor?: { x: number; y: number },
	gap = PLACEMENT_GAP
): { x: number; y: number } {
	const start = anchor ?? (boundsOf(occupied) ? { x: boundsOf(occupied)!.x, y: boundsOf(occupied)!.y } : { x: 0, y: 0 });
	const free = (x: number, y: number) =>
		!occupied.some((o) => overlaps({ x, y, w, h }, o, gap));
	if (free(start.x, start.y)) return { x: start.x, y: start.y };
	// Prefer extending to the right of what's there, then below: boards read left to right.
	const stepX = Math.max(80, Math.min(w, 400) / 2);
	const stepY = Math.max(80, Math.min(h, 400) / 2);
	for (let ring = 1; ring <= 60; ring++) {
		for (let j = 0; j <= ring; j++) {
			const candidates: Array<[number, number]> = [
				[start.x + ring * stepX, start.y + j * stepY],
				[start.x + j * stepX, start.y + ring * stepY]
			];
			for (const [x, y] of candidates) if (free(x, y)) return { x, y };
		}
	}
	// A pathological board: put it below everything.
	const b = boundsOf(occupied)!;
	return { x: b.x, y: b.y + b.h + gap };
}

/**
 * Places `count` items of `w`×`h` on a grid inside `frame`, skipping cells already taken by
 * `occupied` (the frame's current children). Returns one position per item. Columns come from
 * the frame's width; rows continue below the frame when it is full (the caller grows the frame).
 */
export function gridInFrame(
	frame: Rect,
	occupied: readonly Rect[],
	count: number,
	w: number,
	h: number,
	gap = 24
): Array<{ x: number; y: number }> {
	const cols = Math.max(1, Math.floor((frame.w - gap) / (w + gap)));
	const out: Array<{ x: number; y: number }> = [];
	const taken = [...occupied];
	for (let cell = 0; out.length < count && cell < 10_000; cell++) {
		const x = frame.x + gap + (cell % cols) * (w + gap);
		const y = frame.y + gap + Math.floor(cell / cols) * (h + gap);
		const r = { x, y, w, h };
		if (taken.some((o) => overlaps(r, o, gap / 2))) continue;
		out.push({ x, y });
		taken.push(r);
	}
	return out;
}

/** The frame rect grown (never shrunk) to wrap `children` with padding. */
export function growToFit(frame: Rect, children: readonly Rect[], pad = 24): Rect {
	const b = boundsOf(children);
	if (!b) return frame;
	const x2 = Math.max(frame.x + frame.w, b.x + b.w + pad);
	const y2 = Math.max(frame.y + frame.h, b.y + b.h + pad);
	return { x: frame.x, y: frame.y, w: x2 - frame.x, h: y2 - frame.y };
}

/** Lays rects out in a row, column or grid starting at `origin`, keeping their sizes. */
export function arrange(
	rects: readonly Rect[],
	layout: 'row' | 'column' | 'grid',
	origin: { x: number; y: number },
	gap = 24
): Array<{ x: number; y: number }> {
	if (layout === 'row') {
		let x = origin.x;
		return rects.map((r) => {
			const p = { x, y: origin.y };
			x += r.w + gap;
			return p;
		});
	}
	if (layout === 'column') {
		let y = origin.y;
		return rects.map((r) => {
			const p = { x: origin.x, y };
			y += r.h + gap;
			return p;
		});
	}
	const cols = Math.max(1, Math.ceil(Math.sqrt(rects.length)));
	const colW = Math.max(0, ...rects.map((r) => r.w));
	const out: Array<{ x: number; y: number }> = [];
	let y = origin.y;
	for (let i = 0; i < rects.length; i += cols) {
		const row = rects.slice(i, i + cols);
		row.forEach((_, j) => out.push({ x: origin.x + j * (colW + gap), y }));
		y += Math.max(...row.map((r) => r.h)) + gap;
	}
	return out;
}

/**
 * A rough size for `text` at `fontSize` wrapped to `maxWidth`: about half an em per character,
 * greedy word wrap. Only used to size AI-placed notes before the browser measures them.
 */
export function estimateTextSize(
	text: string,
	fontSize: number,
	maxWidth: number,
	lineHeight = 1.4
): { w: number; h: number } {
	const charW = fontSize * 0.5;
	const maxChars = Math.max(1, Math.floor(maxWidth / charW));
	let lines = 0;
	let widest = 0;
	for (const para of text.split('\n')) {
		let line = 0;
		lines++;
		for (const word of para.split(/\s+/).filter(Boolean)) {
			const len = word.length;
			if (line === 0) line = Math.min(len, maxChars);
			else if (line + 1 + len <= maxChars) line += 1 + len;
			else {
				widest = Math.max(widest, line);
				lines += Math.ceil(len / maxChars);
				line = Math.min(len, maxChars);
			}
		}
		widest = Math.max(widest, line);
	}
	return { w: Math.ceil(widest * charW), h: Math.ceil(lines * fontSize * lineHeight) };
}
