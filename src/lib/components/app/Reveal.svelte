<script lang="ts">
	// Content of a live run that grows in when it's added and folds away when it's removed,
	// so what's around it slides along instead of jumping. Only plays for its own block being
	// added or removed: opening a chat shows everything at once.
	import type { Snippet } from 'svelte';
	import { cubicOut } from 'svelte/easing';
	import { prefersReducedMotion } from 'svelte/motion';

	let { active, children }: { active: boolean; children: Snippet } = $props();

	const DURATION_MS = 240;

	function reveal(node: HTMLElement) {
		// The gap to the block before it goes along, or the last few pixels would still jump.
		const gap = parseFloat(getComputedStyle(node.parentElement ?? node).rowGap) || 0;
		return {
			duration: active && !prefersReducedMotion.current ? DURATION_MS : 0,
			easing: cubicOut,
			// A grid row's fraction follows the content's height, also while text streams in.
			css: (t: number) =>
				`display: grid; grid-template-rows: minmax(0, ${t}fr); overflow-y: clip; opacity: ${t}; margin-bottom: ${(t - 1) * gap}px`
		};
	}
</script>

<!-- Blocks that render nothing take no room (and no gap) either. -->
<div class="w-full min-w-0 has-[>div:empty]:hidden" transition:reveal>
	<div class="flex min-w-0 flex-col">{@render children()}</div>
</div>
