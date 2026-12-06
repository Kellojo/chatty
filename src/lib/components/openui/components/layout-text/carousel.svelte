<script lang="ts">
	import ChevronLeftIcon from '@lucide/svelte/icons/chevron-left';
	import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
	import { Button } from '$lib/components/ui/button/index.js';
	import RenderNode from '../../render-node.svelte';
	import type { OpenUIComponentProps } from '../../context.js';
	import { arr, num } from '../values.js';

	let { props }: OpenUIComponentProps<{ children?: unknown; itemWidth?: unknown; gap?: unknown }> =
		$props();

	// `@Each` gives a nested list: one item per element either way.
	const items = $derived(
		arr(props.children)
			.flat()
			.filter((c) => c != null)
	);
	const itemWidth = $derived(Math.min(640, Math.max(80, num(props.itemWidth) ?? 240)));
	const gap = $derived(Math.max(0, num(props.gap) ?? 3) * 4);

	let track: HTMLElement | undefined = $state();
	let canPrev = $state(false);
	let canNext = $state(false);
	// The slides wholly in view (1-based), for the "1–3 of 7" beside the arrows.
	let shown = $state({ from: 1, to: 1 });

	function update() {
		if (!track) return;
		const max = track.scrollWidth - track.clientWidth;
		canPrev = track.scrollLeft > 1;
		canNext = track.scrollLeft < max - 1;
		const view = track.getBoundingClientRect();
		let from = 0;
		let to = 0;
		[...track.children].forEach((child, i) => {
			const box = child.getBoundingClientRect();
			if (box.left >= view.left - 2 && box.right <= view.right + 2) {
				if (!from) from = i + 1;
				to = i + 1;
			}
		});
		// A slide wider than the track is never wholly in view: count the one at its start.
		if (!from) {
			const stride = track.scrollWidth / Math.max(1, track.children.length);
			from = to = Math.min(track.children.length, Math.floor(track.scrollLeft / stride) + 1);
		}
		shown = { from, to };
	}

	$effect(() => {
		if (!track) return;
		void items.length;
		update();
		const observer = new ResizeObserver(update);
		observer.observe(track);
		for (const item of track.children) observer.observe(item);
		return () => observer.disconnect();
	});

	// The side with more to scroll to fades out, so the cut-off item reads as "more this
	// way" rather than text clipped mid-word; the arrows sit below the track, off the content.
	const FADE = '3rem';
	const mask = $derived(
		canPrev || canNext
			? `linear-gradient(to right, ${canPrev ? `transparent, #000 ${FADE}` : '#000'}, ${
					canNext ? `#000 calc(100% - ${FADE}), transparent` : '#000'
				})`
			: undefined
	);

	const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

	/** Scrolls by one item; snapping lines the next one up with the start. */
	function step(direction: 1 | -1) {
		if (!track) return;
		const first = track.firstElementChild as HTMLElement | null;
		const stride = (first?.getBoundingClientRect().width ?? itemWidth) + gap;
		track.scrollBy({ left: direction * stride, behavior: reducedMotion() ? 'auto' : 'smooth' });
	}

	function onkeydown(event: KeyboardEvent) {
		if (event.target !== track || !track) return;
		const behavior = reducedMotion() ? 'auto' : 'smooth';
		if (event.key === 'ArrowRight') step(1);
		else if (event.key === 'ArrowLeft') step(-1);
		else if (event.key === 'Home') track.scrollTo({ left: 0, behavior });
		else if (event.key === 'End') track.scrollTo({ left: track.scrollWidth, behavior });
		else return;
		event.preventDefault();
	}
</script>

<div data-openui-carousel class="min-w-0">
	<!-- The track itself takes focus, so arrow keys page through it (a scroll region needs a tab stop). -->
	<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
	<div
		bind:this={track}
		role="region"
		aria-roledescription="carousel"
		aria-label="Carousel"
		tabindex="0"
		class="flex snap-x snap-mandatory scroll-px-0.5 [scrollbar-width:none] overflow-x-auto overscroll-x-contain rounded-xl p-0.5 outline-none focus-visible:ring-3 focus-visible:ring-ring/30 [&::-webkit-scrollbar]:hidden"
		style:gap="{gap}px"
		style:mask-image={mask}
		onscroll={update}
		{onkeydown}
	>
		{#each items as item, i (i)}
			<!-- Most of the track on a narrow screen, so the next item peeks in. -->
			<div
				role="group"
				aria-roledescription="slide"
				aria-label="{i + 1} of {items.length}"
				class="flex shrink-0 snap-start flex-col *:h-full"
				style:width="{itemWidth}px"
				style:max-width="85%"
			>
				<RenderNode value={item} />
			</div>
		{/each}
	</div>
	{#if canPrev || canNext}
		<!-- Where the view is, then the arrows: one row under the track, so the arrows read as
		     paging this carousel rather than floating loose. -->
		<div class="mt-2 flex items-center justify-between gap-3">
			<p class="text-xs text-muted-foreground tabular-nums" aria-live="polite">
				{shown.from === shown.to ? shown.from : `${shown.from}–${shown.to}`} of {items.length}
			</p>
			<div class="flex gap-1.5">
				{#each [{ dir: -1, can: canPrev }, { dir: 1, can: canNext }] as const as b (b.dir)}
					<Button
						variant="outline"
						size="icon-sm"
						aria-label={b.dir < 0 ? 'Previous' : 'Next'}
						disabled={!b.can}
						class="rounded-full border border-foreground/20 bg-background text-foreground hover:bg-muted disabled:border-border disabled:opacity-40 dark:border-foreground/25 dark:bg-muted dark:hover:bg-accent dark:disabled:border-border"
						onclick={() => step(b.dir)}
					>
						{#if b.dir < 0}<ChevronLeftIcon />{:else}<ChevronRightIcon />{/if}
					</Button>
				{/each}
			</div>
		</div>
	{/if}
</div>
