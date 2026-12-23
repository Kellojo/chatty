<script lang="ts">
	import { onDestroy } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import type { SubagentImage } from '$lib/subagent-tool.js';
	import { formatElapsed } from '$lib/formats.js';
	import { now } from '$lib/state/now.svelte.js';
	import { cn } from '$lib/utils.js';
	import Lazy from './Lazy.svelte';

	/**
	 * The images a subagent looked at: the latest one large, the ones before it as
	 * a strip, or only a strip. Each opens the viewer, which steps through all of them.
	 */
	let {
		images,
		variant = 'latest',
		live = false,
		class: className
	}: {
		images: SubagentImage[];
		variant?: 'latest' | 'strip';
		/** More may come: keep the latest in sight and say how old it is. */
		live?: boolean;
		class?: string;
	} = $props();

	const STRIP = 4;

	/** Gone from the machine, or never readable. */
	const broken = new SvelteSet<string>();
	const usable = $derived(images.filter((image) => !broken.has(image.id)));

	// The next image replaces the shown one only once it has loaded, so it never blinks.
	let ready = $state<string | null>(null);
	let loading: HTMLImageElement | null = null;
	const newest = $derived(usable.at(-1) ?? null);
	$effect(() => {
		const next = newest;
		if (variant !== 'latest' || !next) return;
		const img = new Image();
		loading = img;
		img.onload = () => loading === img && (ready = next.id);
		img.onerror = () => broken.add(next.id);
		img.src = next.thumbUrl;
	});
	onDestroy(() => (loading = null));
	const shown = $derived(usable.find((image) => image.id === ready) ?? null);

	// In the order it saw them, like the viewer: up to the latest while it works, else from the first.
	const endsAtLatest = $derived(variant === 'latest' || live);
	const strip = $derived(
		variant === 'latest'
			? usable.filter((image) => image !== shown).slice(-STRIP)
			: endsAtLatest
				? usable.slice(-STRIP)
				: usable.slice(0, STRIP)
	);
	/** The tile that stands for the images left out: where they'd be. */
	const moreAt = $derived(endsAtLatest ? 0 : STRIP - 1);
	const more = $derived(usable.length - strip.length - (variant === 'latest' && shown ? 1 : 0));

	let open = $state(false);
	let viewedId = $state<string | null>(null);
	const viewedAt = $derived(usable.findIndex((image) => image.id === viewedId));
	const viewed = $derived(usable[viewedAt] ?? null);
	function view(image: SubagentImage | undefined) {
		if (!image) return;
		viewedId = image.id;
		open = true;
	}
	const step = (by: number) => {
		const next = usable[viewedAt + by];
		if (next) viewedId = next.id;
	};

	const focusRing =
		'focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset';
</script>

{#snippet thumb(image: SubagentImage, hidden: number)}
	<button
		type="button"
		class={cn(
			'aspect-video min-w-0 overflow-hidden rounded-md border bg-muted text-xs font-medium text-foreground/80 tabular-nums transition hover:border-foreground/40 hover:text-foreground',
			focusRing,
			variant === 'strip' &&
				(usable.length === 1 ? 'w-64 max-w-full' : 'w-[calc(25%-0.3rem)] max-w-40')
		)}
		title={hidden > 0 ? `Show ${hidden} more images` : image.name}
		aria-label={hidden > 0 ? `Show ${hidden} more images` : `Open ${image.name}`}
		onclick={() => view(image)}
	>
		{#if hidden > 0}
			+{hidden}
		{:else}
			<img
				src={image.thumbUrl}
				alt=""
				loading="lazy"
				decoding="async"
				class="size-full object-cover"
				onerror={() => broken.add(image.id)}
			/>
		{/if}
	</button>
{/snippet}

{#if usable.length > 0}
	<div
		class={cn(
			'flex flex-col gap-1.5 self-stretch',
			// Where the panel is wide but low, the strip goes beside the large image.
			variant === 'latest' && '@sm/details:flex-row',
			className
		)}
	>
		{#if variant === 'latest'}
			<button
				type="button"
				class={cn(
					'relative block aspect-video max-h-[min(13rem,20dvh)] w-full min-w-0 overflow-hidden rounded-lg border bg-muted @sm/details:max-h-52 @sm/details:flex-1',
					focusRing
				)}
				aria-label={shown ? `Open ${shown.name}` : 'Loading image'}
				disabled={!shown}
				onclick={() => view(shown ?? undefined)}
			>
				{#if shown}
					<img src={shown.thumbUrl} alt={shown.name} class="size-full object-contain" />
					<span
						class="absolute inset-x-0 bottom-0 flex items-baseline gap-2 bg-gradient-to-t from-black/85 to-transparent px-2 pt-5 pb-1.5 text-left text-[11px] leading-4 text-white"
					>
						<span class="min-w-0 truncate">{shown.name}</span>
						{#if live && shown.at !== null}
							<span class="ml-auto shrink-0 tabular-nums"
								>{formatElapsed(Math.max(0, now() - shown.at), { coarse: true })} ago</span
							>
						{/if}
					</span>
				{/if}
			</button>
		{/if}
		{#if strip.length > 0}
			<div
				class={variant === 'latest'
					? 'grid shrink-0 grid-cols-4 content-start gap-1.5 @sm/details:w-[4.6rem] @sm/details:grid-cols-1'
					: 'flex flex-wrap gap-1.5'}
			>
				{#each strip as image, i (image.id)}
					{@render thumb(image, i === moreAt && more > 0 ? more + 1 : 0)}
				{/each}
			</div>
		{/if}
	</div>
{/if}

<Lazy when={open} load={() => import('./ImageViewer.svelte')}>
	{#snippet children(ImageViewer)}
		{#if viewed}
			<ImageViewer
				bind:open
				src={viewed.url}
				alt={viewed.name}
				filename={viewed.name}
				series={{ index: viewedAt, count: usable.length, step }}
			/>
		{/if}
	{/snippet}
</Lazy>
