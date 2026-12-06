<script lang="ts">
	import { isElementNode } from '@openuidev/lang-core';
	import RenderNode from '../render-node.svelte';
	import type { OpenUIComponentProps } from '../context.js';
	import { num } from './values.js';

	let { props }: OpenUIComponentProps<{ children?: unknown; columns?: unknown }> = $props();

	// One column on phones (two for Stats); the asked count (2 by default, at most 4) once the chat is wide enough.
	const columns = $derived(Math.min(4, Math.max(1, Math.round(num(props.columns) ?? 2))));
	// Stats are small: a grid of only Stats keeps two side by side on phones too.
	const onlyStats = $derived(
		Array.isArray(props.children) &&
			props.children.length > 0 &&
			props.children.every((child) => isElementNode(child) && child.typeName === 'Stat')
	);
</script>

<!-- Cells stretch to their row's height (Cards fill them); each cell's content starts at the top.
     Two Stats to a line on phones: an odd last one takes the whole line instead of sitting alone in half. -->
<div
	class="grid min-w-0 items-stretch gap-3 @md:grid-cols-(--cols) {onlyStats && columns > 1
		? 'grid-cols-2 @max-md:[&>*:last-child:nth-child(odd)]:col-span-full'
		: 'grid-cols-1'}"
	style="--cols: repeat({columns}, minmax(0, 1fr))"
>
	<RenderNode value={props.children} />
</div>
