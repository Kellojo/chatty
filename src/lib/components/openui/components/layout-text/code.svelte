<script lang="ts">
	import type { Attachment } from 'svelte/attachments';
	import Markdown from '$lib/components/ai/markdown/markdown.svelte';
	import type { OpenUIComponentProps } from '../../context.js';
	import { str } from '../values.js';
	import { codeFence } from './markdown-source.js';

	let { props }: OpenUIComponentProps<{ code?: unknown; language?: unknown }> = $props();

	const content = $derived(codeFence(str(props.code) ?? '', str(props.language)));

	/**
	 * The code scrolls sideways inside its `pre`: a tab stop there lets the
	 * keyboard scroll long lines too, and `data-more-start` / `data-more-end`
	 * (kept up to date as it scrolls and resizes) fade the lines out at the
	 * side with more to scroll to, so a long line never just stops at the edge.
	 * The block is drawn (and re-drawn once highlighted) by the markdown
	 * renderer, so its `pre` is found as it appears.
	 */
	const focusableScroller: Attachment<HTMLElement> = (root) => {
		const edges = (pre: HTMLElement) => {
			const max = pre.scrollWidth - pre.clientWidth;
			// scrollLeft is negative in a right-to-left block; its magnitude is what matters.
			const left = Math.abs(pre.scrollLeft);
			pre.toggleAttribute('data-more-start', max > 1 && left > 1);
			pre.toggleAttribute('data-more-end', max > 1 && left < max - 1);
		};
		const onscroll = (event: Event) => edges(event.currentTarget as HTMLElement);
		const sized = new ResizeObserver((entries) => {
			for (const { target } of entries) {
				const pre = target.closest('pre');
				if (pre) edges(pre);
			}
		});
		const mark = () => {
			for (const pre of root.querySelectorAll('pre')) {
				if (pre.tabIndex !== 0) {
					pre.tabIndex = 0;
					pre.setAttribute('role', 'region');
					pre.setAttribute('aria-label', 'Code');
					pre.addEventListener('scroll', onscroll, { passive: true });
				}
				// Observing again is a no-op; a re-highlighted `code` is picked up here.
				sized.observe(pre);
				const code = pre.firstElementChild;
				if (code) sized.observe(code);
			}
		};
		mark();
		const observer = new MutationObserver(mark);
		observer.observe(root, { childList: true, subtree: true });
		return () => {
			observer.disconnect();
			sized.disconnect();
			for (const pre of root.querySelectorAll('pre')) pre.removeEventListener('scroll', onscroll);
		};
	};
</script>

<!-- Drawn as the chat's own code block: the same highlighting, header and copy button. -->
<div
	data-openui-code
	class="openui-code min-w-0 [&_[data-streamdown=code-block]]:my-0 [&_pre:focus-visible]:ring-3 [&_pre:focus-visible]:ring-ring/30 [&_pre:focus-visible]:outline-none [&_pre:focus-visible]:ring-inset"
	{@attach focusableScroller}
>
	<Markdown {content} streaming={false} />
</div>

<style>
	/*
	 * Long lines fade out at the side there is more to scroll to (the bottom strip with the
	 * scrollbar stays solid), and the scrollbar itself is a thin, always-visible bar where the
	 * system draws one, so a clipped line reads as "scroll for more".
	 */
	.openui-code :global(pre.md-scroll-shadows) {
		--fade: 3rem;
		--start: #000;
		--end: #000;
		/* The block's own surface shows through, also where the edges fade. */
		background: transparent;
		scrollbar-width: thin;
		scrollbar-color: color-mix(in oklab, var(--muted-foreground) 45%, transparent) transparent;
		mask-image:
			linear-gradient(
				to right,
				var(--start),
				#000 var(--fade),
				#000 calc(100% - var(--fade)),
				var(--end)
			),
			linear-gradient(#000, #000);
		mask-size:
			100% calc(100% - 0.75rem),
			100% 0.75rem;
		mask-position: top, bottom;
		mask-repeat: no-repeat;
	}
	.openui-code :global(pre.md-scroll-shadows[data-more-start]) {
		--start: transparent;
	}
	.openui-code :global(pre.md-scroll-shadows[data-more-end]) {
		--end: transparent;
	}

	/*
	 * Inside a Card the block is a section of the card, not a card in a card: no frame or
	 * shadow of its own, just a soft panel the header strip and the code share.
	 */
	:global([data-openui-card]) .openui-code :global([data-streamdown='code-block']) {
		border-color: transparent;
		border-radius: var(--radius-lg);
		box-shadow: none;
		background: color-mix(in oklab, var(--muted) 55%, transparent);
	}
	:global([data-openui-card]) .openui-code :global([data-streamdown='code-block-body']) {
		border-top-color: color-mix(in oklab, var(--border) 60%, transparent);
		background: transparent;
	}
</style>
