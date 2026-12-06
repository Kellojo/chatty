<script lang="ts">
	import ArrowUpRightIcon from '@lucide/svelte/icons/arrow-up-right';
	import { getOpenUIRuntime, safeUrl, type OpenUIComponentProps } from '../context.js';
	import { str } from './values.js';

	let { props }: OpenUIComponentProps<{ text?: unknown; url?: unknown }> = $props();

	const runtime = getOpenUIRuntime();
	const url = $derived(safeUrl(props.url));
	const text = $derived(str(props.text) ?? url ?? '');
</script>

{#if url}
	<!-- Opens through the link-safety dialog, like links in the rest of the reply. The arrow marks it as leaving the chat.
	     The underline is a background line on the inner span, so it runs on under the arrow (an icon gets no
	     text-decoration) and follows the text across wrapped lines. The glyph's own inset spaces it from the text. -->
	<button
		type="button"
		class="group/link w-fit cursor-pointer rounded-sm text-left font-medium wrap-anywhere text-primary outline-none focus-visible:ring-3 focus-visible:ring-ring/30"
		onclick={() => runtime.openUrl(url)}
		><span
			class="bg-linear-to-r from-primary/35 to-primary/35 box-decoration-clone bg-size-[100%_1px] bg-bottom bg-no-repeat pb-0.5 group-hover/link:from-primary group-hover/link:to-primary"
			>{text}<ArrowUpRightIcon
				aria-hidden="true"
				class="inline-block size-3.5 align-[-0.125em] text-muted-foreground group-hover/link:text-primary"
			/></span
		></button
	>
{:else}
	<span>{text}</span>
{/if}
