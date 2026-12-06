<script lang="ts">
	import type { ElementNode } from '@openuidev/lang-core';
	import RenderNode from '../render-node.svelte';
	import type { OpenUIComponentProps } from '../context.js';
	import { arr } from './values.js';

	let { props }: OpenUIComponentProps<{ items?: unknown; ordered?: unknown }> = $props();

	/** A plain string (or number) item, `List(["Quiet"])`, is the ListItem with that title. */
	const asItem = (item: unknown): unknown =>
		typeof item === 'string' || typeof item === 'number'
			? ({
					type: 'element',
					typeName: 'ListItem',
					props: { title: String(item) },
					partial: false,
					hasDynamicProps: false
				} satisfies ElementNode)
			: item;

	const items = $derived(arr(props.items).map(asItem));
</script>

<!-- Its own bordered surface on its own; inside a Card the card is the surface, so only the row hairlines stay. -->
<svelte:element
	this={props.ordered === true ? 'ol' : 'ul'}
	class="flex min-w-0 flex-col divide-y divide-border/60 overflow-hidden rounded-2xl border border-border/60 bg-card in-data-openui-card:rounded-none in-data-openui-card:border-0 in-data-openui-card:bg-transparent"
>
	{#each items as item, i (i)}
		<li
			class="flex min-w-0 items-start gap-3 px-4 py-2.5 in-data-openui-card:px-0 in-data-openui-card:first:pt-0 in-data-openui-card:last:pb-0"
		>
			{#if props.ordered === true}
				<span class="w-5 shrink-0 text-sm leading-6 text-muted-foreground tabular-nums"
					>{i + 1}.</span
				>
			{/if}
			<div class="min-w-0 flex-1"><RenderNode value={item} /></div>
		</li>
	{/each}
</svelte:element>
