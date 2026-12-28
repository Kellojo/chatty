// A compact text description of a board for the model (canvas_get_board, the turn's selection
// block). Same idea as the whiteboard app's describeElements: one line per item with its id,
// type, rounded rect and label, non-default values only. See docs/canvas/PLAN.md §6.1.
import { htmlPageSize, ITEM_PROPS, type BoardItem } from '$lib/boards/items.js';
import type { Rect } from '$lib/boards/geometry.js';

export const MAX_DESCRIBED_ITEMS = 150;
const MAX_LABEL = 80;

export interface DescribeOptions {
	/** Only this frame and its items. */
	frame?: string;
	/** Selected item ids and the visible area, when the canvas sent them with the turn. */
	selected?: readonly string[];
	viewport?: Rect;
	/** Items described before the rest is summarised (default MAX_DESCRIBED_ITEMS). */
	maxItems?: number;
}

function short(s: string): string {
	const line = s.replace(/\s+/g, ' ').trim();
	return JSON.stringify(line.length > MAX_LABEL ? line.slice(0, MAX_LABEL - 1) + '…' : line);
}

const r = Math.round;
export function rectText(i: Pick<BoardItem, 'x' | 'y' | 'w' | 'h'>): string {
	return `@${r(i.x)},${r(i.y)} ${r(i.w)}x${r(i.h)}`;
}

/** An item's rect as the tools take it: an html item's size is its page's (see htmlPageSize). */
export function itemRectText(item: BoardItem): string {
	return rectText(item.type === 'html' ? { ...item, ...htmlPageSize(item) } : item);
}

/** Props that differ from the type's defaults, so the line only says what's special. */
function nonDefault(item: BoardItem): Record<string, unknown> {
	const defaults = ITEM_PROPS[item.type].safeParse({});
	const base = (defaults.success ? defaults.data : {}) as Record<string, unknown>;
	const out: Record<string, unknown> = {};
	for (const [k, v] of Object.entries(item.props)) {
		if (JSON.stringify(v) !== JSON.stringify(base[k])) out[k] = v;
	}
	return out;
}

/** One line for an item, e.g. `page2 html "Checkout" @24,56 390x640 in f1 · v3 of 3: tighter header · AI`. */
export function describeItem(item: BoardItem, childCount?: number): string {
	const p = nonDefault(item);
	const parts = [`${item.id} ${item.type}`];
	const text = (k: string) => (typeof p[k] === 'string' && p[k] ? short(p[k] as string) : null);
	switch (item.type) {
		case 'note':
			if (p.color) parts.push(String(p.color));
			parts.push(text('text') ?? '(empty)');
			break;
		case 'text':
			if (p.size) parts.push(`size ${String(p.size)}`);
			parts.push(text('text') ?? '(empty)');
			break;
		case 'image': {
			const label = text('title') ?? text('alt');
			if (label) parts.push(label);
			if (p.alt && p.title) parts.push(`alt ${text('alt')}`);
			if (p.attachmentId) parts.push(`attachment ${String(p.attachmentId)}`);
			else if (p.src) parts.push(String(p.src));
			break;
		}
		case 'html':
		case 'frame':
			parts.push(short(String(item.props.title ?? '')));
			break;
		case 'arrow': {
			const label = text('label');
			if (label) parts.push(label);
			break;
		}
	}
	parts.push(itemRectText(item));
	if (item.type === 'arrow' && Array.isArray(item.props.points)) {
		const pts = (item.props.points as Array<[number, number]>).map(
			([x, y]) => `${r(item.x + x)},${r(item.y + y)}`
		);
		parts.push(`points ${pts.join(' → ')}`);
	}
	if (item.parentId) parts.push(`in ${item.parentId}`);
	if (childCount !== undefined) parts.push(`— ${childCount} item${childCount === 1 ? '' : 's'}`);
	let line = parts.join(' ');
	if (item.html) {
		const summary = item.html.summary ? `: ${short(item.html.summary).slice(1, -1)}` : '';
		line += ` · v${item.html.n} of ${item.html.count}${summary}`;
	}
	if (item.aiTurnId) line += ' · AI';
	return line;
}

function countByType(items: readonly BoardItem[]): string {
	const counts = new Map<string, number>();
	for (const i of items) counts.set(i.type, (counts.get(i.type) ?? 0) + 1);
	return [...counts].map(([t, n]) => `${n} ${t}${n === 1 ? '' : 's'}`).join(', ');
}

/**
 * The board as text: a header, the selection and viewport, then frames with their items
 * indented below them, then loose items. Past `maxItems` the rest is summarised by type.
 * Returns null when `frame` is given but isn't a live frame.
 */
export function describeBoard(
	board: { version: number; preset: string },
	items: readonly BoardItem[],
	options: DescribeOptions = {}
): string | null {
	const max = options.maxItems ?? MAX_DESCRIBED_ITEMS;
	const byId = new Map(items.map((i) => [i.id, i]));
	let scope = items;
	if (options.frame) {
		const frame = byId.get(options.frame);
		if (!frame || frame.type !== 'frame') return null;
		scope = [frame, ...items.filter((i) => i.parentId === frame.id)];
	}

	const lines: string[] = [];
	const header = options.frame
		? `Frame ${options.frame}: ${scope.length - 1} item${scope.length === 2 ? '' : 's'}`
		: `Canvas: ${items.length} item${items.length === 1 ? '' : 's'}${
				board.preset !== 'blank' ? `, preset ${board.preset}` : ''
			} (version ${board.version})`;
	lines.push(header);
	if (options.viewport) lines.push(`User's view: ${rectText(options.viewport)}`);
	if (options.selected?.length) {
		const sel = options.selected.map((id) => {
			const i = byId.get(id);
			return i ? `${id} (${i.type})` : `${id} (gone)`;
		});
		lines.push(`Selected: ${sel.join(', ')}`);
	}
	if (scope.length === 0) {
		lines.push('(empty — omit x/y when adding and the server places items)');
		return lines.join('\n');
	}

	// Frames first, each followed by its items; then items not in a frame. Reading order
	// (top to bottom, left to right) inside each group.
	const reading = (a: BoardItem, b: BoardItem) => a.y - b.y || a.x - b.x;
	const frames = scope.filter((i) => i.type === 'frame').sort(reading);
	const inFrame = new Set(frames.map((f) => f.id));
	const ordered: Array<{ item: BoardItem; indent: boolean; children?: BoardItem[] }> = [];
	for (const f of frames) {
		const children = scope.filter((i) => i.parentId === f.id).sort(reading);
		ordered.push({ item: f, indent: false, children });
		for (const c of children) ordered.push({ item: c, indent: true });
	}
	for (const i of scope
		.filter((i) => i.type !== 'frame' && !(i.parentId && inFrame.has(i.parentId)))
		.sort(reading))
		ordered.push({ item: i, indent: false });

	for (const { item, indent, children } of ordered.slice(0, max)) {
		const line = describeItem(item, children?.length);
		lines.push(indent ? `  ${line}` : line);
	}
	const rest = ordered.slice(max).map((o) => o.item);
	if (rest.length > 0) {
		lines.push(
			`…and ${rest.length} more (${countByType(rest)}). Pass frame=<id> to canvas_get_board to list one frame's items.`
		);
	}
	return lines.join('\n');
}
