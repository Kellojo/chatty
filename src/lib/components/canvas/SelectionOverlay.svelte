<script lang="ts">
	// Screen-space chrome over the board: selection outlines, resize handles / arrow endpoints,
	// the marquee, snap guides and the arrow being drawn. Only handles take pointer events.
	import type { Rect } from '$lib/boards/geometry.js';
	import type { BoardItem } from '$lib/boards/items.js';
	import { arrowPoints, HANDLES, type Handle, type SnapGuides } from './canvas-geometry.js';
	import type { Viewport } from './viewport.svelte.js';

	let {
		viewport,
		selected,
		showHandles,
		marquee,
		guides,
		draft
	}: {
		viewport: Viewport;
		selected: BoardItem[];
		showHandles: boolean;
		marquee: Rect | null;
		guides: SnapGuides;
		/** The arrow being drawn, endpoints in board coordinates. */
		draft: { from: { x: number; y: number }; to: { x: number; y: number } } | null;
	} = $props();

	const PAD = 4;
	const screenRect = (it: BoardItem) => {
		const a = viewport.toScreen(it.x, it.y);
		return {
			x: a.x - PAD,
			y: a.y - PAD,
			w: it.w * viewport.z + PAD * 2,
			h: it.h * viewport.z + PAD * 2
		};
	};
	// Handles would pile up over an item that is small on screen (zoomed far out, on phones):
	// corners only below 80px, none below 32px (zoom in, or move it, instead).
	const CORNERS: readonly Handle[] = ['nw', 'ne', 'se', 'sw'];
	const shownHandles = (r: Rect): readonly Handle[] =>
		Math.min(r.w, r.h) < 32 ? [] : Math.min(r.w, r.h) < 80 ? CORNERS : HANDLES;
	const handlePos = (r: Rect, h: Handle) => ({
		x: h.includes('w') ? r.x : h.includes('e') ? r.x + r.w : r.x + r.w / 2,
		y: h.includes('n') ? r.y : h.includes('s') ? r.y + r.h : r.y + r.h / 2
	});
	const CURSORS: Record<Handle, string> = {
		n: 'ns-resize',
		s: 'ns-resize',
		e: 'ew-resize',
		w: 'ew-resize',
		ne: 'nesw-resize',
		sw: 'nesw-resize',
		nw: 'nwse-resize',
		se: 'nwse-resize'
	};
	const single = $derived(showHandles && selected.length === 1 ? selected[0] : null);
	const draftScreen = $derived(
		draft
			? {
					a: viewport.toScreen(draft.from.x, draft.from.y),
					b: viewport.toScreen(draft.to.x, draft.to.y)
				}
			: null
	);
</script>

<div class="pointer-events-none absolute inset-0 z-10 overflow-hidden">
	{#each selected as it (it.id)}
		{#if it.type !== 'arrow'}
			{@const r = screenRect(it)}
			<div
				class="absolute rounded-[10px] border-2 border-info"
				style:left="{r.x}px"
				style:top="{r.y}px"
				style:width="{r.w}px"
				style:height="{r.h}px"
			></div>
		{:else}
			{@const pts = arrowPoints(it).map(([x, y]) => viewport.toScreen(x, y))}
			<svg class="absolute inset-0 size-full overflow-visible" aria-hidden="true">
				<polyline
					points={pts.map((p) => `${p.x},${p.y}`).join(' ')}
					fill="none"
					stroke="var(--info)"
					stroke-width="6"
					stroke-opacity="0.3"
					stroke-linecap="round"
				/>
			</svg>
		{/if}
	{/each}

	{#if single && single.type !== 'arrow'}
		{@const r = screenRect(single)}
		{#each shownHandles(r) as h (h)}
			{@const p = handlePos(r, h)}
			<div
				class="pointer-events-auto absolute size-3 -translate-x-1/2 -translate-y-1/2 rounded-[3px] border-[1.5px] border-info bg-white pointer-coarse:size-5"
				style:left="{p.x}px"
				style:top="{p.y}px"
				style:cursor={CURSORS[h]}
				data-handle={h}
				data-handle-item={single.id}
				aria-hidden="true"
			></div>
		{/each}
	{:else if single && single.type === 'arrow'}
		{@const pts = arrowPoints(single)}
		{#each [0, pts.length - 1] as index (index)}
			{@const p = viewport.toScreen(pts[index][0], pts[index][1])}
			<div
				class="pointer-events-auto absolute size-3 -translate-x-1/2 -translate-y-1/2 cursor-move rounded-full border-[1.5px] border-info bg-white pointer-coarse:size-5"
				style:left="{p.x}px"
				style:top="{p.y}px"
				data-endpoint={index}
				data-handle-item={single.id}
				aria-hidden="true"
			></div>
		{/each}
	{/if}

	{#each guides.x as gx, i (i)}
		<div
			class="absolute top-0 bottom-0 w-px bg-info/70"
			style:left="{viewport.toScreen(gx, 0).x}px"
		></div>
	{/each}
	{#each guides.y as gy, i (i)}
		<div
			class="absolute right-0 left-0 h-px bg-info/70"
			style:top="{viewport.toScreen(0, gy).y}px"
		></div>
	{/each}

	{#if marquee}
		<div
			class="absolute border border-info bg-info/10"
			style:left="{marquee.x}px"
			style:top="{marquee.y}px"
			style:width="{marquee.w}px"
			style:height="{marquee.h}px"
		></div>
	{/if}

	{#if draftScreen}
		<svg class="absolute inset-0 size-full overflow-visible text-foreground/70" aria-hidden="true">
			<line
				x1={draftScreen.a.x}
				y1={draftScreen.a.y}
				x2={draftScreen.b.x}
				y2={draftScreen.b.y}
				stroke="currentColor"
				stroke-width="2"
				stroke-linecap="round"
			/>
		</svg>
	{/if}
</div>
