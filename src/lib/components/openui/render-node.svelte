<script lang="ts">
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import { isElementNode, type ElementNode } from '@openuidev/lang-core';
	import RenderNode from './render-node.svelte';
	import Text from './components/text.svelte';
	import { OPENUI_COMPONENTS } from './registry.js';

	/** Renders an evaluated value: a component, a list of them, or plain text. */
	let { value }: { value: unknown } = $props();

	/** A bare string or number among children (`Col(["hello"])`), shown as the Text it stands for. */
	const textNode = (text: string | number): ElementNode => ({
		type: 'element',
		typeName: 'Text',
		props: { text },
		partial: false,
		hasDynamicProps: false
	});
</script>

{#if Array.isArray(value)}
	{#each value as item, i (i)}
		<RenderNode value={item} />
	{/each}
{:else if isElementNode(value)}
	{@const Component = OPENUI_COMPONENTS[value.typeName]}
	{#if Component}
		<!-- One component failing leaves the rest of the program standing. -->
		<svelte:boundary
			onerror={(error) => console.warn(`[openui] ${value.typeName} couldn’t be shown:`, error)}
		>
			<Component props={value.props} node={value} />
			{#snippet failed()}
				<p
					class="flex items-center gap-1.5 rounded-md border border-warning/30 bg-warning/5 px-2 py-1 text-xs text-warning-foreground"
					role="note"
				>
					<TriangleAlertIcon class="size-3.5 shrink-0" aria-hidden="true" />
					{value.typeName} couldn’t be shown
				</p>
			{/snippet}
		</svelte:boundary>
	{/if}
{:else if typeof value === 'string' || typeof value === 'number'}
	{@const node = textNode(value)}
	<Text props={node.props} {node} />
{/if}
