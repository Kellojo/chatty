// Turns the AI's item specs (geometry optional) into concrete board ops (docs/canvas/PLAN.md §2
// decision 4). Omitted positions are filled in so new items never overlap what is on the board
// or each other: free items go to the first free spot near the content, items with a `parent`
// frame go on a grid inside it and the frame grows to wrap them. Pure: no DB access.
import {
	htmlBoxSize,
	ITEM_PROPS,
	ITEM_SIZES,
	type BoardItem,
	type BoardItemType
} from '$lib/boards/items.js';
import type { AddOp, BoardOp, UpdateOp } from '$lib/boards/ops.js';
import {
	boundsOf,
	estimateTextSize,
	findFreeSpot,
	FRAME_LABEL_SPACE,
	gridInFrame,
	growToFit,
	overlaps,
	type Rect
} from '$lib/boards/geometry.js';
import { BoardOpError } from './service.js';

/** What the model sends for one item (canvas_add_items, canvas_set_html). */
export interface ItemSpec {
	id?: string;
	type: BoardItemType;
	x?: number;
	y?: number;
	/** html: the size of the page itself, without the item's title bar and border. */
	w?: number;
	h?: number;
	/** A frame on the board, or one created earlier in the same call. */
	parent?: string;
	text?: string;
	label?: string;
	color?: string;
	title?: string;
	size?: string;
	attachmentId?: string;
	src?: string;
	alt?: string;
	/** html: the first version, and its label. */
	html?: string;
	summary?: string;
	/** arrow: board coordinates, at least two. */
	points?: Array<[number, number]>;
}

/** The spec fields that become props, per type (`text` is an arrow's label). */
const PROP_FIELDS = {
	note: { text: 'text', color: 'color' },
	text: { text: 'text', size: 'size' },
	image: { attachmentId: 'attachmentId', src: 'src', alt: 'alt', title: 'title' },
	html: { title: 'title' },
	frame: { title: 'title' },
	arrow: { text: 'label', label: 'label', points: 'points' }
} satisfies Record<BoardItemType, Record<string, string>>;

const ALL_PROP_FIELDS = [
	'text',
	'label',
	'color',
	'title',
	'size',
	'attachmentId',
	'src',
	'alt',
	'points'
] as const;
type PropField = (typeof ALL_PROP_FIELDS)[number];

/**
 * The props a spec or patch sets for an item of `type`. Throws a BoardOpError naming a field
 * the type doesn't have, so the model learns instead of the value silently vanishing. Arrow
 * points are returned as given (board coordinates); see arrowGeometry.
 */
export function specProps(
	type: BoardItemType,
	id: string,
	spec: Partial<Record<PropField, unknown>>
): Record<string, unknown> {
	const fields: Record<string, string> = PROP_FIELDS[type];
	const props: Record<string, unknown> = {};
	for (const field of ALL_PROP_FIELDS) {
		const value = spec[field];
		if (value === undefined) continue;
		const prop = fields[field];
		if (!prop) throw new BoardOpError(`${id}: a ${type} has no "${field}"`);
		props[prop] = value;
	}
	// Keep only keys the type's schema knows (a guard if the two tables drift apart).
	const known = Object.keys(ITEM_PROPS[type].shape);
	return Object.fromEntries(Object.entries(props).filter(([k]) => known.includes(k)));
}

/** An arrow's rect and its points made relative to that rect, from board-coordinate points. */
export function arrowGeometry(points: ReadonlyArray<readonly [number, number]>): {
	rect: Rect;
	points: Array<[number, number]>;
} {
	const b = boundsOf(points.map(([x, y]) => ({ x, y, w: 0, h: 0 })))!;
	return {
		rect: { x: b.x, y: b.y, w: Math.max(1, b.w), h: Math.max(1, b.h) },
		points: points.map(([x, y]) => [x - b.x, y - b.y])
	};
}

const NOTE_FONT = 15;
const NOTE_PAD = 16;
const TEXT_FONT: Record<string, number> = { s: 14, m: 18, l: 24, xl: 36 };

/** The size an item gets when the spec leaves it out. Notes and text grow with their text. */
function specSize(spec: ItemSpec): { w: number; h: number } {
	const size = ITEM_SIZES[spec.type];
	if (spec.type === 'html') {
		const box = htmlBoxSize({ w: spec.w ?? 0, h: spec.h ?? 0 });
		return {
			w: spec.w != null ? Math.max(size.minW, box.w) : size.w,
			h: spec.h != null ? Math.max(size.minH, box.h) : size.h
		};
	}
	const w = Math.max(size.minW, spec.w ?? size.w);
	if (spec.h != null) return { w, h: Math.max(size.minH, spec.h) };
	if (spec.type === 'note' && spec.text) {
		const est = estimateTextSize(spec.text, NOTE_FONT, w - 2 * NOTE_PAD);
		return { w, h: Math.max(size.h, est.h + 2 * NOTE_PAD) };
	}
	if (spec.type === 'text' && spec.text) {
		const font = TEXT_FONT[spec.size ?? 'l'] ?? 24;
		const est = estimateTextSize(spec.text, font, spec.w ?? 640);
		return {
			w: spec.w != null ? w : Math.max(size.minW, Math.min(640, est.w + 8)),
			h: Math.max(size.minH, est.h + 8)
		};
	}
	return { w, h: Math.max(size.minH, size.h) };
}

/** The space an item blocks for placement: frames also reserve their title strip above. */
function blocked(type: BoardItemType, r: Rect): Rect {
	return type === 'frame'
		? { x: r.x, y: r.y - FRAME_LABEL_SPACE, w: r.w, h: r.h + FRAME_LABEL_SPACE }
		: r;
}

interface Placed {
	id?: string;
	type: BoardItemType;
	parent: string | null;
	rect: Rect;
}

export interface PlanOptions {
	/** Where free placement starts looking (default: the top left of the board's content). */
	anchor?: { x: number; y: number };
}

export interface Plan {
	ops: BoardOp[];
	/** For each add op, in op order: the index of the spec it came from. */
	specIndex: number[];
}

/**
 * Plans `add` ops for `specs` against the board's live `items`, plus `update` ops that grow
 * existing frames to wrap new children. New frames are added before the other items, so a
 * spec can name a frame created in the same call as its parent (that frame needs an id).
 * Throws a BoardOpError for a parent that isn't a frame.
 */
export function planAdds(
	items: readonly BoardItem[],
	specs: readonly ItemSpec[],
	options: PlanOptions = {}
): Plan {
	const byId = new Map(items.map((i) => [i.id, i]));
	const placed: Placed[] = items.map((i) => ({
		id: i.id,
		type: i.type,
		parent: i.parentId,
		rect: { x: i.x, y: i.y, w: i.w, h: i.h }
	}));
	const newFrames = new Map<string, number>();
	specs.forEach((s, i) => {
		if (s.type === 'frame' && s.id) newFrames.set(s.id, i);
	});
	for (const [i, s] of specs.entries()) {
		if (!s.parent) continue;
		const label = s.id ?? `item ${i + 1}`;
		if (newFrames.has(s.parent)) {
			if (s.type === 'frame') throw new BoardOpError(`frames can't be nested (${label})`);
			continue;
		}
		const p = byId.get(s.parent);
		if (!p) throw new BoardOpError(`frame ${s.parent} does not exist`);
		if (p.type !== 'frame') throw new BoardOpError(`${s.parent} is a ${p.type}, not a frame`);
		if (s.type === 'frame') throw new BoardOpError(`frames can't be nested (${label})`);
	}

	const rects: Array<Rect | null> = specs.map(() => null);
	/** Blocked rects of everything except `skip` (a frame being filled) and its title strip. */
	const occupied = (skip?: string) =>
		placed.filter((p) => !skip || p.id !== skip).map((p) => blocked(p.type, p.rect));
	const place = (i: number, rect: Rect) => {
		rects[i] = rect;
		const s = specs[i];
		placed.push({ id: s.id, type: s.type, parent: s.parent ?? null, rect });
	};
	const hasXY = (s: ItemSpec) => s.x != null && s.y != null;
	const anchorOf = (s: ItemSpec) =>
		s.x != null || s.y != null
			? {
					x: s.x ?? options.anchor?.x ?? boundsOf(occupied())?.x ?? 0,
					y: s.y ?? options.anchor?.y ?? boundsOf(occupied())?.y ?? 0
				}
			: options.anchor;
	const fixedRect = (s: ItemSpec): Rect => {
		if (s.type === 'arrow' && s.points) return arrowGeometry(s.points).rect;
		return { x: s.x!, y: s.y!, ...specSize(s) };
	};
	/** Grid cells for a frame's new children, avoiding everything but the frame itself. */
	const fillFrame = (frameId: string, frame: Rect, childIdx: number[]) => {
		for (const i of childIdx) {
			const { w, h } = specSize(specs[i]);
			const [pos] = gridInFrame(frame, occupied(frameId), 1, w, h);
			place(i, { ...pos, w, h });
		}
	};
	/** Grows a placed frame around its children, so later placement avoids the new area. */
	const growPlaced = (frameId: string) => {
		const frame = placed.find((p) => p.id === frameId)!;
		const kids = placed.filter((p) => p.parent === frameId).map((p) => p.rect);
		frame.rect = growToFit(frame.rect, kids);
		const i = newFrames.get(frameId);
		if (i !== undefined) rects[i] = frame.rect;
	};
	const childrenOf = (frameId: string) =>
		specs.flatMap((s, i) => (s.parent === frameId && !rects[i] ? [i] : []));

	// Items with explicit geometry (and arrows with points) go first: they are where the model
	// said, and everything placed automatically must avoid them.
	for (const [i, s] of specs.entries()) {
		if (hasXY(s) || (s.type === 'arrow' && s.points)) place(i, fixedRect(s));
	}

	// New frames, with their auto-placed children laid out inside before the frame is placed,
	// so the frame is placed at its final (grown) size.
	for (const [frameId, i] of newFrames) {
		const s = specs[i];
		const kids = childrenOf(frameId);
		if (rects[i]) {
			fillFrame(frameId, rects[i]!, kids);
			growPlaced(frameId);
			continue;
		}
		const size = specSize(s);
		// Lay the children out in a frame at the origin with nothing around it...
		const local: Rect[] = [];
		for (const k of kids) {
			const { w, h } = specSize(specs[k]);
			const [pos] = gridInFrame({ x: 0, y: 0, ...size }, local, 1, w, h);
			local.push({ ...pos, w, h });
		}
		const grown = growToFit({ x: 0, y: 0, ...size }, local);
		// ...then find room for the grown frame and move it all there.
		const spot = findFreeSpot(occupied(), grown.w, grown.h + FRAME_LABEL_SPACE, anchorOf(s));
		const at = { x: spot.x, y: spot.y + FRAME_LABEL_SPACE };
		place(i, { ...at, w: grown.w, h: grown.h });
		kids.forEach((k, j) => place(k, { ...local[j], x: local[j].x + at.x, y: local[j].y + at.y }));
	}

	// Children of frames already on the board: grid inside; the frames grow at the end.
	for (const [i, s] of specs.entries()) {
		if (rects[i] || !s.parent || newFrames.has(s.parent)) continue;
		const { w, h } = specSize(s);
		const [pos] = gridInFrame(byId.get(s.parent)!, occupied(s.parent), 1, w, h);
		place(i, { ...pos, w, h });
		growPlaced(s.parent);
	}

	// Everything else: the first free spot.
	for (const [i, s] of specs.entries()) {
		if (rects[i]) continue;
		const size = specSize(s);
		if (s.type === 'frame') {
			const spot = findFreeSpot(occupied(), size.w, size.h + FRAME_LABEL_SPACE, anchorOf(s));
			place(i, { x: spot.x, y: spot.y + FRAME_LABEL_SPACE, ...size });
		} else {
			place(i, { ...findFreeSpot(occupied(), size.w, size.h, anchorOf(s)), ...size });
		}
	}

	// Frames grow (never shrink) to wrap their children, also ones given explicit positions.
	for (const frameId of newFrames.keys()) growPlaced(frameId);
	const grownFrames = new Map<string, Rect>();
	for (const s of specs) {
		if (!s.parent || newFrames.has(s.parent) || grownFrames.has(s.parent)) continue;
		growPlaced(s.parent);
		grownFrames.set(s.parent, placed.find((p) => p.id === s.parent)!.rect);
	}

	const toAdd = (i: number): AddOp => {
		const s = specs[i];
		const r = rects[i]!;
		const label = s.id ?? `item ${i + 1}`;
		const props = specProps(s.type, label, s);
		if (s.type === 'arrow' && s.points) props.points = arrowGeometry(s.points).points;
		if (s.type !== 'html' && (s.html !== undefined || s.summary !== undefined))
			throw new BoardOpError(`${label}: only html items take "html" and "summary"`);
		const op: AddOp = {
			op: 'add',
			type: s.type,
			x: Math.round(r.x),
			y: Math.round(r.y),
			w: Math.round(r.w),
			h: Math.round(r.h),
			props
		};
		if (s.id) op.id = s.id;
		if (s.parent) op.parentId = s.parent;
		if (s.html !== undefined) op.html = s.html;
		if (s.summary !== undefined) op.summary = s.summary;
		return op;
	};
	const order = [
		...specs.flatMap((s, i) => (s.type === 'frame' ? [i] : [])),
		...specs.flatMap((s, i) => (s.type === 'frame' ? [] : [i]))
	];
	const ops: BoardOp[] = order.map(toAdd);
	for (const [id, r] of grownFrames) {
		const frame = byId.get(id)!;
		if (r.w === frame.w && r.h === frame.h) continue;
		const grow: UpdateOp = { op: 'update', id, w: Math.round(r.w), h: Math.round(r.h) };
		ops.push(grow);
	}
	return { ops, specIndex: order };
}

/** Room kept below an item that grew. */
const GROW_GAP = 24;

/**
 * Update ops that make item `id` `h` tall without covering what is below it: when something is
 * in the way, everything below in the same frame (or on the open board) moves down by as much
 * as the item grew, so rows stay aligned. Its frame grows along, by the same rule.
 */
export function growItemOps(items: readonly BoardItem[], id: string, h: number): UpdateOp[] {
	const item = items.find((i) => i.id === id);
	if (!item || h <= item.h) return [];
	const ops: UpdateOp[] = [{ op: 'update', id, h: Math.round(h) }];
	const by = Math.round(h) - item.h;
	const bottom = item.y + item.h;
	const top = (i: BoardItem) => blocked(i.type, i).y;
	const siblings = items.filter((i) => i.parentId === item.parentId && i.id !== id);
	const below = siblings.filter((i) => top(i) >= bottom);
	const added = { x: item.x, y: bottom, w: item.w, h: by + GROW_GAP };
	const push = below.some((i) => i.type !== 'arrow' && overlaps(added, blocked(i.type, i)));
	if (push) for (const i of below) ops.push({ op: 'update', id: i.id, y: i.y + by });

	const frame = item.parentId ? items.find((i) => i.id === item.parentId) : undefined;
	if (frame) {
		const moved = new Set(push ? below.map((i) => i.id) : []);
		const children = [
			{ ...item, h: item.h + by },
			...siblings.map((i) => (moved.has(i.id) ? { ...i, y: i.y + by } : i))
		];
		ops.push(...growItemOps(items, frame.id, growToFit(frame, children).h));
	}
	return ops;
}
