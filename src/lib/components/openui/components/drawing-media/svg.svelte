<script lang="ts">
	import { isElementNode } from '@openuidev/lang-core';
	import RenderNode from '../../render-node.svelte';
	import type { OpenUIComponentProps } from '../../context.js';
	import SvgNode from './svg-node.svelte';
	import {
		DRAWABLE,
		defaultMaxWidth,
		length,
		setSvgScale,
		viewBoxSize,
		viewBox as safeViewBox
	} from './svg.js';
	import { arr, str } from '../values.js';

	let {
		props
	}: OpenUIComponentProps<{
		children?: unknown;
		viewBox?: unknown;
		label?: unknown;
		width?: unknown;
		height?: unknown;
	}> = $props();

	const nodes = $derived(arr(props.children));
	const drawable = (v: unknown) => isElementNode(v) && DRAWABLE.has(v.typeName);
	const shapes = $derived(nodes.filter(drawable));
	/** Anything else the model put in (a Text, say) shows below the drawing. */
	const rest = $derived(nodes.filter((v) => !drawable(v)));

	const viewBox = $derived(safeViewBox(props.viewBox));
	const label = $derived(str(props.label)?.trim());
	const width = $derived(length(props.width));
	const height = $derived(length(props.height));
	/** Without a width, a small viewBox isn't blown up to the whole column. */
	const maxWidth = $derived(width || height ? undefined : defaultMaxWidth(viewBox));

	/**
	 * The drawing's size on screen, measured once laid out; until then an
	 * estimate from the width it asks for, so labels start near their size.
	 */
	let element = $state<SVGSVGElement | null>(null);
	let rendered = $state<{ width: number; height: number } | null>(null);
	$effect(() => {
		if (!element || typeof ResizeObserver === 'undefined') return;
		const svg = element;
		const measure = () => {
			const box = svg.getBoundingClientRect();
			rendered = box.width > 0 && box.height > 0 ? { width: box.width, height: box.height } : null;
		};
		measure();
		const observer = new ResizeObserver(measure);
		observer.observe(svg);
		return () => observer.disconnect();
	});
	const unitsPerPx = $derived.by(() => {
		const box = viewBoxSize(viewBox);
		if (rendered) return Math.max(box.width / rendered.width, box.height / rendered.height);
		const px = width?.endsWith('px') ? Number.parseFloat(width) : (maxWidth ?? 400);
		return px > 0 ? box.width / px : 1;
	});
	setSvgScale({
		get unitsPerPx() {
			return unitsPerPx;
		}
	});
</script>

<!-- Narrower than its column, the drawing sits in the middle of it. -->
<svg
	bind:this={element}
	data-openui-svg
	class="mx-auto block h-auto max-w-full overflow-hidden text-foreground"
	{viewBox}
	preserveAspectRatio="xMidYMid meet"
	style:width={width ?? '100%'}
	style:max-width={maxWidth === undefined ? undefined : `${maxWidth}px`}
	style:height
	role={label ? 'img' : undefined}
	aria-label={label || undefined}
	aria-hidden={label ? undefined : 'true'}
	focusable="false"
>
	<SvgNode value={shapes} />
</svg>
{#if rest.length}
	<RenderNode value={rest} />
{/if}
