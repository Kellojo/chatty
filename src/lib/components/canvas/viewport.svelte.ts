// The canvas camera: pan offset (screen px) and zoom. Screen coordinates are relative to the
// canvas element's top left; board ("world") coordinates are what items are stored in.
//   screen = world * z + (x, y)
/* eslint-disable svelte/prefer-svelte-reactivity -- bookkeeping maps/sets local to a gesture or save; nothing renders from them */
import type { Rect } from '$lib/boards/geometry.js';

export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 4;

/** Screen areas covered by chrome (ChatView's top bar, the composer, the left toolbar). */
export interface Insets {
	top: number;
	right: number;
	bottom: number;
	left: number;
}
export const DEFAULT_INSETS: Insets = { top: 64, right: 24, bottom: 120, left: 64 };

const clampZoom = (z: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));
const storageKey = (boardId: string) => `canvas-viewport:${boardId}`;

export class Viewport {
	x = $state(0);
	y = $state(0);
	z = $state(1);
	/** The canvas element's size in px (kept in sync by the canvas). */
	width = $state(0);
	height = $state(0);

	/** The visible board area. */
	visible = $derived<Rect>({
		x: -this.x / this.z,
		y: -this.y / this.z,
		w: this.width / this.z,
		h: this.height / this.z
	});

	toWorld(sx: number, sy: number): { x: number; y: number } {
		return { x: (sx - this.x) / this.z, y: (sy - this.y) / this.z };
	}

	toScreen(wx: number, wy: number): { x: number; y: number } {
		return { x: wx * this.z + this.x, y: wy * this.z + this.y };
	}

	panBy(dx: number, dy: number): void {
		this.x += dx;
		this.y += dy;
	}

	/** Zooms by `factor` keeping the screen point (sx, sy) over the same board point. */
	zoomAt(sx: number, sy: number, factor: number): void {
		const z = clampZoom(this.z * factor);
		const k = z / this.z;
		this.x = sx - (sx - this.x) * k;
		this.y = sy - (sy - this.y) * k;
		this.z = z;
	}

	/** Sets the zoom around the centre of the usable area. */
	setZoom(z: number, insets: Insets = DEFAULT_INSETS): void {
		const cx = insets.left + (this.width - insets.left - insets.right) / 2;
		const cy = insets.top + (this.height - insets.top - insets.bottom) / 2;
		this.zoomAt(cx, cy, clampZoom(z) / this.z);
	}

	/** Fits `rect` into the area not covered by chrome, never zooming in past `maxZoom`. */
	zoomTo(rect: Rect, { insets = DEFAULT_INSETS, maxZoom = 1, padding = 48 } = {}): void {
		const availW = Math.max(80, this.width - insets.left - insets.right);
		const availH = Math.max(80, this.height - insets.top - insets.bottom);
		const z = clampZoom(
			Math.min(maxZoom, availW / (rect.w + padding * 2), availH / (rect.h + padding * 2))
		);
		this.z = z;
		this.x = insets.left + (availW - rect.w * z) / 2 - rect.x * z;
		this.y = insets.top + (availH - rect.h * z) / 2 - rect.y * z;
	}

	/** Centres board point (wx, wy) in the usable area at the current zoom. */
	centerOn(wx: number, wy: number, insets: Insets = DEFAULT_INSETS): void {
		const cx = insets.left + (this.width - insets.left - insets.right) / 2;
		const cy = insets.top + (this.height - insets.top - insets.bottom) / 2;
		this.x = cx - wx * this.z;
		this.y = cy - wy * this.z;
	}

	/** Restores the saved camera for a board; false when there is none. */
	load(boardId: string): boolean {
		try {
			const raw = localStorage.getItem(storageKey(boardId));
			if (!raw) return false;
			const v = JSON.parse(raw) as { x?: unknown; y?: unknown; z?: unknown };
			if (typeof v.x !== 'number' || typeof v.y !== 'number' || typeof v.z !== 'number')
				return false;
			if (![v.x, v.y, v.z].every(Number.isFinite)) return false;
			this.x = v.x;
			this.y = v.y;
			this.z = clampZoom(v.z);
			return true;
		} catch {
			return false;
		}
	}

	save(boardId: string): void {
		try {
			localStorage.setItem(
				storageKey(boardId),
				JSON.stringify({ x: Math.round(this.x), y: Math.round(this.y), z: this.z })
			);
		} catch {
			// Storage blocked or full: the camera just isn't remembered.
		}
	}
}

/** The zoom factor for one wheel event (ctrl/⌘+wheel, trackpad pinch). */
export function wheelZoomFactor(e: Pick<WheelEvent, 'deltaY' | 'deltaMode'>): number {
	const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
	return Math.exp(-Math.max(-100, Math.min(100, dy)) * 0.0025);
}

/**
 * Two-finger touch: tracks active pointers and turns their movement into pan + zoom.
 * `update` returns true while a pinch is in progress (callers then skip their own drag).
 */
export class PinchTracker {
	private pointers = new Map<number, { x: number; y: number }>();
	private last: { cx: number; cy: number; dist: number } | null = null;

	get active(): boolean {
		return this.pointers.size >= 2;
	}

	down(id: number, x: number, y: number): void {
		this.pointers.set(id, { x, y });
		this.last = this.measure();
	}

	move(id: number, x: number, y: number, viewport: Viewport): boolean {
		if (!this.pointers.has(id)) return false;
		this.pointers.set(id, { x, y });
		if (this.pointers.size < 2) return false;
		const now = this.measure();
		if (now && this.last) {
			viewport.panBy(now.cx - this.last.cx, now.cy - this.last.cy);
			if (this.last.dist > 0) viewport.zoomAt(now.cx, now.cy, now.dist / this.last.dist);
		}
		this.last = now;
		return true;
	}

	up(id: number): void {
		this.pointers.delete(id);
		this.last = this.measure();
	}

	private measure(): { cx: number; cy: number; dist: number } | null {
		const [a, b] = [...this.pointers.values()];
		if (!a || !b) return null;
		return { cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, dist: Math.hypot(a.x - b.x, a.y - b.y) };
	}
}
