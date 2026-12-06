<script lang="ts">
	import InfoIcon from '@lucide/svelte/icons/info';
	import type { OpenUIComponentProps } from '../../context.js';
	import { str } from '../values.js';

	let { props }: OpenUIComponentProps<{ text?: unknown; cite?: unknown }> = $props();

	const cite = $derived(str(props.cite)?.trim());
</script>

{#if cite}
	<!-- A quotation: a bar down its side, the source below (blockquote + figcaption/cite). -->
	<figure class="flex min-w-0 flex-col gap-1.5 border-l-3 border-foreground/30 py-0.5 pl-4">
		<blockquote
			class="leading-7 wrap-break-word whitespace-pre-line text-foreground in-data-openui-card:text-sm in-data-openui-card:leading-6"
		>
			<p>{str(props.text) ?? ''}</p>
		</blockquote>
		<figcaption class="text-sm text-muted-foreground">
			<span aria-hidden="true">— </span><cite class="not-italic">{cite}</cite>
		</figcaption>
	</figure>
{:else}
	<!-- A callout: an info-tinted panel with an info icon, so it never reads as a quotation and
	     stays visible on a muted surface too. -->
	<div
		data-openui-callout
		role="note"
		class="flex min-w-0 items-start gap-2.5 rounded-lg border border-info/30 bg-info/10 p-3 text-sm leading-6 text-foreground dark:bg-info/15"
	>
		<InfoIcon class="mt-1 size-4 shrink-0 text-info-foreground" aria-hidden="true" />
		<p class="min-w-0 wrap-break-word whitespace-pre-line">{str(props.text) ?? ''}</p>
	</div>
{/if}
