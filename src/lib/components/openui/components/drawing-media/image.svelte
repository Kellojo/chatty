<script lang="ts">
	import DownloadIcon from '@lucide/svelte/icons/download';
	import ImageIcon from '@lucide/svelte/icons/image';
	import ImageOffIcon from '@lucide/svelte/icons/image-off';
	import LoaderIcon from '@lucide/svelte/icons/loader-circle';
	import ImageViewer from '$lib/components/app/ImageViewer.svelte';
	import { autoImageUrl } from '$lib/components/ai/markdown/image-url.js';
	import { getToolResultsContext } from '$lib/openui/tool-results.js';
	import type { OpenUIComponentProps } from '../../context.js';
	import { num, str } from '../values.js';
	import { imageSource } from './media.js';

	let {
		props
	}: OpenUIComponentProps<{
		src?: unknown;
		alt?: unknown;
		aspectRatio?: unknown;
		radius?: unknown;
		fit?: unknown;
	}> = $props();

	const RADIUS: Record<string, string> = {
		none: 'rounded-none',
		sm: 'rounded-md',
		md: 'rounded-lg',
		lg: 'rounded-xl',
		full: 'rounded-full'
	};

	const source = $derived(imageSource(props.src));
	const alt = $derived(str(props.alt)?.trim() ?? '');
	/** A round image is a circle unless a ratio is given. */
	const ratio = $derived(
		Math.min(5, Math.max(0.2, num(props.aspectRatio) ?? (props.radius === 'full' ? 1 : 1.5)))
	);
	const rounded = $derived(
		typeof props.radius === 'string' && Object.hasOwn(RADIUS, props.radius)
			? RADIUS[props.radius]
			: 'rounded-xl'
	);
	const fit = $derived(props.fit === 'contain' ? 'object-contain' : 'object-cover');

	const toolResults = getToolResultsContext();
	/**
	 * A remote image the reply's own tool results returned loads by itself, through the
	 * image proxy (see image-url.ts); any other only once the user clicks its placeholder.
	 */
	const proxied = $derived(
		source?.kind === 'remote' ? autoImageUrl(source.src, toolResults?.scope) : null
	);
	let requested = $state(false);
	/** The proxy refused or failed: the placeholder shows instead. */
	let proxyFailed = $state(false);
	let failed = $state(false);
	/** What the <img> shows: inline data, the clicked-for remote URL, or the proxy. */
	const displaySrc = $derived.by(() => {
		if (!source || failed) return null;
		if (source.kind === 'inline' || requested) return source.src;
		return proxied && !proxyFailed ? proxied : null;
	});
	/** The src that finished loading: until the current one does, a spinner shows. */
	let loadedSrc = $state<string | null>(null);
	const loaded = $derived(!!displaySrc && loadedSrc === displaySrc);
	let img = $state<HTMLImageElement | null>(null);
	// An image that loaded before hydration fired its load event already.
	$effect(() => {
		if (img?.complete && img.naturalWidth > 0) loadedSrc = img.getAttribute('src');
	});
	let viewing = $state(false);
	function onerror() {
		if (displaySrc === proxied && !requested) proxyFailed = true;
		else failed = true;
	}
	const loadLabel = $derived(
		['Load image', alt, source?.kind === 'remote' ? `from ${source.host}` : '']
			.filter(Boolean)
			.join(' ')
	);
</script>

<!-- The border frames the placeholder only: around a loaded picture (a round one most of all) it reads as a stray ring. -->
<figure
	data-openui-image
	class="relative w-full min-w-0 overflow-hidden bg-muted {rounded} {loaded
		? ''
		: 'border border-border/60'}"
	style:aspect-ratio={ratio}
>
	{#if displaySrc}
		<button
			type="button"
			class="block size-full cursor-zoom-in focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset"
			aria-label="View {alt || 'image'} full size"
			onclick={() => (viewing = true)}
		>
			<img
				bind:this={img}
				src={displaySrc}
				{alt}
				referrerpolicy="no-referrer"
				decoding="async"
				class="size-full transition-opacity duration-300 {fit} {loaded ? '' : 'opacity-0'}"
				onload={() => (loadedSrc = displaySrc)}
				{onerror}
			/>
		</button>
		{#if !loaded}
			<div
				class="pointer-events-none absolute inset-0 flex animate-pulse items-center justify-center bg-muted"
				role="status"
				aria-label="Loading {alt || 'image'}"
			>
				<LoaderIcon class="size-5 animate-spin text-muted-foreground" aria-hidden="true" />
			</div>
		{/if}
		<ImageViewer bind:open={viewing} src={displaySrc} {alt} filename={alt || undefined} />
	{:else if source?.kind === 'remote' && !failed}
		<button
			type="button"
			class="group flex size-full cursor-pointer flex-col items-center justify-center gap-2 p-4 text-center text-muted-foreground transition-colors hover:bg-accent/50 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset"
			aria-label={loadLabel}
			onclick={() => (requested = true)}
		>
			<ImageIcon class="size-6" aria-hidden="true" />
			{#if alt}<span class="line-clamp-2 text-sm font-medium text-pretty text-foreground"
					>{alt}</span
				>{/if}
			<span
				class="inline-flex max-w-full items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-xs font-medium wrap-anywhere text-primary-foreground shadow-xs transition-colors group-hover:bg-primary/90"
				><DownloadIcon class="size-3.5 shrink-0" aria-hidden="true" />Load from {source.host}</span
			>
		</button>
	{:else}
		<div
			class="flex size-full flex-col items-center justify-center gap-1.5 p-4 text-center text-xs text-muted-foreground"
			role="img"
			aria-label={alt || 'Image not available'}
		>
			<ImageOffIcon class="size-5" aria-hidden="true" />
			<span>Image not available{alt ? `: ${alt}` : ''}</span>
		</div>
	{/if}
</figure>
