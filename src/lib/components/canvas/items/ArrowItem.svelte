<script lang="ts">
	import type { BoardItem } from '$lib/boards/items.js';

	let { item }: { item: BoardItem } = $props();

	const points = $derived(
		Array.isArray(item.props.points) && item.props.points.length >= 2
			? (item.props.points as Array<[number, number]>)
			: ([
					[0, 0],
					[item.w, 0]
				] as Array<[number, number]>)
	);
	const d = $derived(points.map(([x, y], i) => `${i ? 'L' : 'M'}${x} ${y}`).join(' '));
	/** The arrowhead at the last point, along the last segment. */
	const head = $derived.by(() => {
		const [x2, y2] = points[points.length - 1];
		const [x1, y1] = points[points.length - 2];
		const a = Math.atan2(y2 - y1, x2 - x1);
		const len = 12;
		const spread = 0.45;
		const p = (t: number) => `${x2 - len * Math.cos(a + t)} ${y2 - len * Math.sin(a + t)}`;
		return `M${p(spread)} L${x2} ${y2} L${p(-spread)}`;
	});
	const label = $derived(typeof item.props.label === 'string' ? item.props.label : '');
	const mid = $derived.by(() => {
		const [x1, y1] = points[0];
		const [x2, y2] = points[points.length - 1];
		return { x: (x1 + x2) / 2, y: (y1 + y2) / 2 };
	});
</script>

<svg
	class="pointer-events-none absolute top-0 left-0 overflow-visible text-foreground/70"
	width="1"
	height="1"
	aria-hidden="true"
>
	<!-- A wide invisible stroke makes the thin line easy to grab. -->
	<path {d} fill="none" stroke="transparent" stroke-width="16" style="pointer-events: stroke" />
	<path
		{d}
		fill="none"
		stroke="currentColor"
		stroke-width="2"
		stroke-linecap="round"
		stroke-linejoin="round"
	/>
	<path
		d={head}
		fill="none"
		stroke="currentColor"
		stroke-width="2"
		stroke-linecap="round"
		stroke-linejoin="round"
	/>
</svg>
{#if label}
	<div
		class="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded-md bg-background px-1.5 py-0.5 text-xs whitespace-nowrap text-muted-foreground"
		style:left="{mid.x}px"
		style:top="{mid.y}px"
	>
		{label}
	</div>
{/if}
