// Selection and direct manipulation: click / shift-click / marquee, moving (with snapping and
// dropping into frames), resizing, arrow endpoints, and the selection commands (nudge, delete,
// duplicate, align, order, wrap in a frame, select all).
/* eslint-disable svelte/prefer-svelte-reactivity -- bookkeeping maps/sets local to a gesture or save; nothing renders from them */
import { SvelteSet } from 'svelte/reactivity';
import { boundsOf, type Rect } from '$lib/boards/geometry.js';
import { ITEM_SIZES, type BoardItem } from '$lib/boards/items.js';
import type { BoardOp, UpdateOp } from '$lib/boards/ops.js';
import type { BoardStore } from './board-store.svelte.js';
import type { Before, History } from './history.svelte.js';
import type { Viewport } from './viewport.svelte.js';
import { copyOps, withContents } from './board-clipboard.js';
import {
	alignRects,
	arrowFromPoints,
	arrowPoints,
	frameAt,
	itemsInRect,
	rectOf,
	resizeRect,
	snapMove,
	type Alignment,
	type Handle,
	type SnapGuides
} from './canvas-geometry.js';
import { newItemId } from './create.js';

type Drag =
	| {
			kind: 'move';
			sx: number;
			sy: number;
			/** Start positions of everything that moves (selected items + frames' children). */
			start: Map<string, { x: number; y: number }>;
			/** Selected items whose own update is sent (not children of a moving frame). */
			roots: string[];
			bounds: Rect;
			before: Before;
			moved: boolean;
			/** The item clicked: becomes the only selection on a click without movement. */
			clicked: string | null;
	  }
	| {
			kind: 'resize';
			id: string;
			handle: Handle;
			sx: number;
			sy: number;
			start: Rect;
			before: Before;
	  }
	| {
			kind: 'endpoint';
			id: string;
			index: number;
			sx: number;
			sy: number;
			start: Array<[number, number]>;
			before: Before;
	  }
	| { kind: 'marquee'; sx: number; sy: number; base: string[] };

/** Snap distance in screen px. */
const SNAP_PX = 6;
/** Pointer travel (screen px) before a press becomes a drag. */
const DRAG_SLOP = 3;

export class Selection {
	ids = new SvelteSet<string>();
	/** The marquee being drawn, in screen px. */
	marquee = $state<Rect | null>(null);
	/** Snap lines while moving, in board coordinates. */
	guides = $state<SnapGuides>({ x: [], y: [] });
	/** Whether a move/resize is in progress (hides the context toolbar). */
	dragging = $state(false);

	/** The selected items, in stacking order. */
	items: BoardItem[];
	single: BoardItem | null;

	private drag: Drag | null = null;

	constructor(
		private store: BoardStore,
		private viewport: Viewport,
		private history: History
	) {
		this.items = $derived(this.store.list.filter((i) => this.ids.has(i.id)));
		this.single = $derived(this.items.length === 1 ? this.items[0] : null);
	}

	has(id: string): boolean {
		return this.ids.has(id);
	}

	set(ids: Iterable<string>): void {
		this.ids.clear();
		for (const id of ids) this.ids.add(id);
	}

	toggle(id: string): void {
		if (this.ids.has(id)) this.ids.delete(id);
		else this.ids.add(id);
	}

	remove(id: string): void {
		this.ids.delete(id);
	}

	clear(): void {
		this.ids.clear();
	}

	selectAll(): void {
		this.set(this.store.list.map((i) => i.id));
	}

	/** Drops ids of items that no longer exist. */
	prune(): void {
		for (const id of [...this.ids]) if (!this.store.get(id)) this.ids.delete(id);
	}

	// ---- gestures (screen coordinates relative to the canvas) ----

	/** Press on an item (or one of its parts). */
	pressItem(id: string, sx: number, sy: number, shift: boolean): void {
		let clicked: string | null = null;
		if (shift) this.toggle(id);
		else if (!this.ids.has(id)) this.set([id]);
		else clicked = id;
		if (!this.ids.has(id)) return; // Shift-click removed it: nothing to drag.
		this.startMove(sx, sy, clicked);
	}

	pressHandle(id: string, handle: Handle, sx: number, sy: number): void {
		const it = this.store.get(id);
		if (!it) return;
		this.drag = {
			kind: 'resize',
			id,
			handle,
			sx,
			sy,
			start: rectOf(it),
			before: this.history.capture([id])
		};
	}

	pressEndpoint(id: string, index: number, sx: number, sy: number): void {
		const it = this.store.get(id);
		if (!it) return;
		this.drag = {
			kind: 'endpoint',
			id,
			index,
			sx,
			sy,
			start: arrowPoints(it),
			before: this.history.capture([id])
		};
	}

	/** Press on empty board: starts a marquee (adding to the selection with shift). */
	pressEmpty(sx: number, sy: number, shift: boolean): void {
		if (!shift) this.clear();
		this.drag = { kind: 'marquee', sx, sy, base: [...this.ids] };
	}

	get active(): boolean {
		return this.drag !== null;
	}

	move(sx: number, sy: number, opts: { snap: boolean; keepAspect: boolean }): void {
		const d = this.drag;
		if (!d) return;
		const z = this.viewport.z;
		const dxs = sx - d.sx;
		const dys = sy - d.sy;
		if (d.kind === 'marquee') {
			const r = {
				x: Math.min(d.sx, sx),
				y: Math.min(d.sy, sy),
				w: Math.abs(dxs),
				h: Math.abs(dys)
			};
			this.marquee = r;
			const a = this.viewport.toWorld(r.x, r.y);
			const inside = itemsInRect(this.store.list, { x: a.x, y: a.y, w: r.w / z, h: r.h / z });
			this.set([...d.base, ...inside]);
			return;
		}
		if (!this.dragging && Math.abs(dxs) + Math.abs(dys) < DRAG_SLOP) return;
		this.dragging = true;
		if (d.kind === 'move') {
			d.moved = true;
			let dx = dxs / z;
			let dy = dys / z;
			if (opts.snap) {
				const others = this.store.list
					.filter((i) => !d.start.has(i.id) && i.type !== 'arrow')
					.map(rectOf);
				const s = snapMove(d.bounds, dx, dy, others, SNAP_PX / z);
				dx = s.dx;
				dy = s.dy;
				this.guides = s.guides;
			}
			for (const [id, p] of d.start) {
				const it = this.store.get(id);
				if (!it) continue;
				it.x = Math.round(p.x + dx);
				it.y = Math.round(p.y + dy);
			}
		} else if (d.kind === 'resize') {
			const it = this.store.get(d.id);
			if (!it) return;
			const size = ITEM_SIZES[it.type];
			const aspect = opts.keepAspect || it.type === 'image' ? d.start.w / d.start.h : undefined;
			const r = resizeRect(
				d.start,
				d.handle,
				dxs / z,
				dys / z,
				{ w: size.minW, h: size.minH },
				aspect
			);
			Object.assign(it, r);
		} else if (d.kind === 'endpoint') {
			const it = this.store.get(d.id);
			if (!it) return;
			const pts = d.start.map((p) => [...p] as [number, number]);
			const i = d.index < 0 ? pts.length - 1 : d.index;
			pts[i] = [pts[i][0] + dxs / z, pts[i][1] + dys / z];
			const a = arrowFromPoints(pts);
			Object.assign(it, {
				x: a.x,
				y: a.y,
				w: a.w,
				h: a.h,
				props: { ...it.props, points: a.points }
			});
		}
	}

	/** Ends the gesture and saves what it changed. */
	end(): void {
		const d = this.drag;
		this.drag = null;
		this.marquee = null;
		this.guides = { x: [], y: [] };
		const wasDragging = this.dragging;
		this.dragging = false;
		if (!d || d.kind === 'marquee') return;
		if (d.kind === 'move') {
			if (!d.moved) {
				if (d.clicked) this.set([d.clicked]);
				return;
			}
			void this.history.run(this.moveOps(d), d.before);
			return;
		}
		if (!wasDragging) return;
		const it = this.store.get(d.id);
		if (!it) return;
		const op: UpdateOp = { op: 'update', id: it.id, x: it.x, y: it.y, w: it.w, h: it.h };
		if (d.kind === 'endpoint') op.props = { points: it.props.points };
		void this.history.run([op], d.before);
	}

	/** Abandons a gesture (Esc, pointer cancel): puts things back where they were. */
	cancel(): void {
		const d = this.drag;
		if (d && d.kind !== 'marquee') {
			for (const [id, prev] of d.before) {
				const it = this.store.get(id);
				if (it && prev)
					Object.assign(it, { x: prev.x, y: prev.y, w: prev.w, h: prev.h, props: prev.props });
			}
		}
		this.drag = null;
		this.marquee = null;
		this.guides = { x: [], y: [] };
		this.dragging = false;
	}

	private startMove(sx: number, sy: number, clicked: string | null): void {
		const selected = this.items;
		const start = new Map<string, { x: number; y: number }>();
		for (const it of selected) start.set(it.id, { x: it.x, y: it.y });
		const frames = new Set(selected.filter((i) => i.type === 'frame').map((i) => i.id));
		for (const c of this.store.list)
			if (c.parentId && frames.has(c.parentId) && !start.has(c.id))
				start.set(c.id, { x: c.x, y: c.y });
		const roots = selected.filter((i) => !(i.parentId && frames.has(i.parentId))).map((i) => i.id);
		this.drag = {
			kind: 'move',
			sx,
			sy,
			start,
			roots,
			bounds: boundsOf(selected.map(rectOf)) ?? { x: 0, y: 0, w: 0, h: 0 },
			before: this.history.capture(roots),
			moved: false,
			clicked
		};
	}

	/** Moved items' updates; items (not frames) dropped into or out of a frame change parent. */
	private moveOps(d: Extract<Drag, { kind: 'move' }>): BoardOp[] {
		const frames = this.store.list.filter((i) => i.type === 'frame' && !d.start.has(i.id));
		const ops: BoardOp[] = [];
		for (const id of d.roots) {
			const it = this.store.get(id);
			if (!it) continue;
			const op: UpdateOp = { op: 'update', id, x: it.x, y: it.y };
			if (it.type !== 'frame') {
				const parent = frameAt(rectOf(it), frames);
				if (parent !== it.parentId) op.parentId = parent;
			}
			ops.push(op);
		}
		return ops;
	}

	// ---- commands ----

	nudge(dx: number, dy: number): void {
		const ops: BoardOp[] = this.roots().map((i) => ({
			op: 'update',
			id: i.id,
			x: i.x + dx,
			y: i.y + dy
		}));
		void this.history.run(ops);
	}

	deleteSelected(): number {
		const sel = this.items;
		if (sel.length === 0) return 0;
		// Frames go last so their children are deleted (not just taken out) when both are selected.
		const ordered = [...sel].sort(
			(a, b) => Number(a.type === 'frame') - Number(b.type === 'frame')
		);
		const ops: BoardOp[] = ordered.map((i) => ({ op: 'delete', id: i.id }));
		this.clear();
		void this.history.run(ops);
		return ops.length;
	}

	/** Copies the selection (frames with their contents) 24px down-right and selects the copies. */
	async duplicate(conversationId: string): Promise<void> {
		const sel = this.items;
		if (sel.length === 0) return;
		const items = withContents(sel, this.store.list).map((i) => $state.snapshot(i) as BoardItem);
		const { ops, ids } = await copyOps(
			{ boardId: this.store.boardId, conversationId, items },
			{ conversationId, dx: 24, dy: 24, parentOf: (it) => it.parentId }
		);
		if (await this.history.run(ops)) this.set(sel.map((i) => ids.get(i.id)!));
	}

	align(to: Alignment): void {
		const items = this.roots().filter((i) => i.type !== 'arrow');
		const ops: BoardOp[] = alignRects(items.map(rectOf), to)
			.map((p, i) => ({ op: 'update' as const, id: items[i].id, ...p }))
			.filter((p, i) => p.x !== items[i].x || p.y !== items[i].y);
		void this.history.run(ops);
	}

	/** Puts the selection above or below everything else, keeping its own order. */
	order(to: 'front' | 'back'): void {
		const ops: BoardOp[] = this.items.map((i) => ({ op: 'update', id: i.id, order: to }));
		void this.history.run(to === 'front' ? ops : ops.reverse());
	}

	/** Wraps the selection in a new frame and returns its id. Frames can't be nested. */
	wrapInFrame(pad = 24): string | null {
		const items = this.items;
		const b = boundsOf(items.map(rectOf));
		if (!b || items.some((i) => i.type === 'frame')) return null;
		const id = newItemId('frame');
		const rect = { x: b.x - pad, y: b.y - pad, w: b.w + pad * 2, h: b.h + pad * 2 };
		void this.history.run([
			{ op: 'add', id, type: 'frame', ...rect },
			...items.map((i): BoardOp => ({ op: 'update', id: i.id, parentId: id }))
		]);
		this.set([id]);
		return id;
	}

	/** The selected items, without those a selected frame moves along anyway. */
	private roots(): BoardItem[] {
		const frames = new Set(this.items.filter((i) => i.type === 'frame').map((i) => i.id));
		return this.items.filter((i) => !(i.parentId && frames.has(i.parentId)));
	}
}
