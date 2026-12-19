<script lang="ts">
	// Bottom-right overview: plain item rects and the visible area. Click or drag to jump.
	import { boundsOf } from '$lib/boards/geometry.js';
	import type { BoardItem } from '$lib/boards/items.js';
	import type { Viewport } from './viewport.svelte.js';

	let {
		items,
		viewport,
		class: className = '',
		style = undefined
	}: { items: BoardItem[]; viewport: Viewport; class?: string; style?: string } = $props();

	const W = 160;
	const H = 100;

	/** The world area shown: all items plus the visible area, with a margin. */
	const world = $derived.by(() => {
		const b = boundsOf([...items, viewport.visible]) ?? viewport.visible;
		const m = Math.max(b.w, b.h) * 0.05;
		const x = b.x - m;
		const y = b.y - m;
		const w = b.w + m * 2;
		const h = b.h + m * 2;
		// Keep the minimap's aspect ratio.
		const k = Math.max(w / W, h / H);
		return { x: x - (W * k - w) / 2, y: y - (H * k - h) / 2, k };
	});
	const sx = (x: number) => (x - world.x) / world.k;
	const sy = (y: number) => (y - world.y) / world.k;

	let dragging = false;
	function jump(e: PointerEvent, el: SVGSVGElement) {
		const r = el.getBoundingClientRect();
		const wx = world.x + (e.clientX - r.left) * world.k;
		const wy = world.y + (e.clientY - r.top) * world.k;
		viewport.x = viewport.width / 2 - wx * viewport.z;
		viewport.y = viewport.height / 2 - wy * viewport.z;
	}
</script>

<div
	class="absolute right-3 z-[15] rounded-xl border border-border bg-popover p-1.5 shadow-[0_1px_2px_oklch(0_0_0/6%),0_4px_16px_oklch(0_0_0/8%)] {className}"
	{style}
	data-canvas-ignore
>
	<svg
		width={W}
		height={H}
		class="block cursor-pointer touch-none rounded-md bg-muted"
		role="img"
		aria-label="Board overview. Click to move the view"
		onpointerdown={(e) => {
			dragging = true;
			e.currentTarget.setPointerCapture(e.pointerId);
			jump(e, e.currentTarget);
		}}
		onpointermove={(e) => dragging && jump(e, e.currentTarget)}
		onpointerup={() => (dragging = false)}
		onpointercancel={() => (dragging = false)}
	>
		{#each items as it (it.id)}
			{#if it.type !== 'arrow'}
				<rect
					x={sx(it.x)}
					y={sy(it.y)}
					width={Math.max(1, it.w / world.k)}
					height={Math.max(1, it.h / world.k)}
					rx="1"
					class={it.type === 'frame'
						? 'fill-none stroke-muted-foreground/40'
						: 'fill-muted-foreground/45'}
				/>
			{/if}
		{/each}
		<rect
			x={sx(viewport.visible.x)}
			y={sy(viewport.visible.y)}
			width={viewport.visible.w / world.k}
			height={viewport.visible.h / world.k}
			rx="2"
			class="fill-info/10 stroke-info"
			stroke-width="1.5"
		/>
	</svg>
</div>
