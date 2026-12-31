<script lang="ts">
	import { isElementNode } from '@openuidev/lang-core';
	import RenderNode from '../render-node.svelte';
	import type { OpenUIComponentProps } from '../context.js';
	import { groupFiles } from './file-runs.js';
	import { arr, str } from './values.js';

	let { props }: OpenUIComponentProps<{ children?: unknown; title?: unknown; subtitle?: unknown }> =
		$props();

	const title = $derived(str(props.title));
	const subtitle = $derived(str(props.subtitle));

	// Data sections start right under the header, as in a widget, so they get its hairline too.
	const DIVIDED = new Set(['Table', 'List', 'Chart']);
	const divided = $derived.by(() => {
		const first = (
			Array.isArray(props.children) ? arr(props.children).flat() : [props.children]
		)[0];
		return isElementNode(first) && DIVIDED.has(first.typeName);
	});
</script>

<!-- Fills its cell (equal heights in a Grid row) with content flowing from the top.
     A Card inside another Card (or a Box tile) is tighter, so nesting doesn't pile up padding;
     `--card-pad` lets the header's hairline reach the card's edges at any of them.
     `data-openui-card-titled` lets a section inside (a chart) drop a header of its own. -->
<section
	data-openui-card
	data-openui-card-titled={title ? '' : undefined}
	class="flex h-full min-w-0 flex-col justify-start gap-3 rounded-2xl border border-border/60 bg-card p-(--card-pad) text-sm text-card-foreground shadow-xs [--card-pad:--spacing(4)] in-data-openui-box:[--card-pad:--spacing(3.5)] in-data-openui-card:rounded-xl in-data-openui-card:[--card-pad:--spacing(3)]"
>
	{#if title || subtitle}
		<!-- A widget's header box: 12px from the top, at least 36px tall (the icon chip's row),
		     14px semibold over a 12px line, so a Card's title sits level with a widget's beside it.
		     Long titles wrap, and break inside a word only when it can't fit on its own line. -->
		<header
			class={[
				'-mt-1 flex min-h-9 min-w-0 flex-col justify-center wrap-break-word',
				divided &&
					'mx-[calc(var(--card-pad)*-1)] box-content border-b border-border/60 px-(--card-pad) pb-3'
			]}
		>
			{#if title}<h3 class="text-sm leading-5 font-semibold text-pretty text-foreground">
					{title}
				</h3>{/if}
			{#if subtitle}<p class="text-xs leading-4 text-pretty text-muted-foreground">
					{subtitle}
				</p>{/if}
		</header>
	{/if}
	<RenderNode value={groupFiles(props.children)} />
</section>
