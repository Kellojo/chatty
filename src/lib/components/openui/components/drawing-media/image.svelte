<script lang="ts">
	import { getContext } from 'svelte';
	import DownloadIcon from '@lucide/svelte/icons/download';
	import ImageIcon from '@lucide/svelte/icons/image';
	import ImageOffIcon from '@lucide/svelte/icons/image-off';
	import LoaderIcon from '@lucide/svelte/icons/loader-circle';
	import ImageViewer from '$lib/components/app/ImageViewer.svelte';
	import { autoImageUrl, proxiedImageUrl } from '$lib/components/ai/markdown/image-url.js';
	import { requestImage } from '$lib/components/ai/markdown/request-image.js';
	import { getToolResultsContext } from '$lib/openui/tool-results.js';
	import { getTrustedImageHosts } from '$lib/state/trusted-image-hosts.svelte.js';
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

	// Set by the message's markdown: a relative `src` is a file in this chat's workspace.
	const conversationId = getContext<string | null | undefined>('conversationId');
	const source = $derived(imageSource(props.src, conversationId));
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
	const trustedHosts = getTrustedImageHosts();
	/**
	 * A remote image the reply's own tool results returned, or one on a host the user
	 * trusts, loads by itself through the image proxy (see image-url.ts); any other only
	 * once the user clicks its placeholder.
	 */
	const proxied = $derived(
		source?.kind === 'remote'
			? autoImageUrl(source.src, toolResults?.scope, trustedHosts?.hosts)
			: null
	);
	/** The user clicked, and the proxy may load the image now. */
	let requested = $state(false);
	/** The proxy refused or failed: the placeholder shows instead. */
	let proxyFailed = $state(false);
	let failed = $state(false);
	/** What the <img> shows: inline data, a workspace file, or a remote image through the proxy. */
	const displaySrc = $derived.by(() => {
		if (!source || failed) return null;
		if (source.kind !== 'remote') return source.src;
		if (requested) return proxiedImageUrl(source.src);
		return proxied && !proxyFailed ? proxied : null;
	});
	/** The src that finished loading: until the current one does, a spinner shows. */
	let loadedSrc = $state<string | null>(null);
	const loaded = $derived(!!displaySrc && loadedSrc === displaySrc);
	let img = $state<HTMLImageElement | null>(null);
	/** The loaded picture's own pixel size, for the src it belongs to. */
	let natural = $state<{ src: string; w: number; h: number } | null>(null);
	function markLoaded(el: HTMLImageElement) {
		const src = el.getAttribute('src');
		loadedSrc = src;
		if (src) natural = { src, w: el.naturalWidth, h: el.naturalHeight };
	}
	// An image that loaded before hydration fired its load event already.
	$effect(() => {
		if (img?.complete && img.naturalWidth > 0) markLoaded(img);
	});
	let figureWidth = $state(0);
	/** A vector image scales without blurring, so it may fill the frame at any size. */
	const vector = $derived(
		!!displaySrc &&
			(displaySrc.startsWith('data:image/svg') ||
				/\.svgz?$/i.test(
					source?.kind === 'remote'
						? new URL(source.src).pathname
						: source?.kind === 'workspace'
							? source.path
							: ''
				))
	);
	/**
	 * A bitmap smaller than the frame (an item icon, a thumbnail) stretched to fill it is a
	 * blur: it shows at its own size and shape instead, centred. Once capped the frame is
	 * exactly that wide, so the check holds steady rather than flipping back.
	 */
	const small = $derived(
		loaded && !vector && natural?.src === displaySrc && natural.w > 0 && natural.h > 0
			? natural.w <= figureWidth + 1
			: false
	);
	let viewing = $state(false);
	/** What the viewer saves the picture as: a workspace file keeps its own name. */
	const viewerName = $derived(
		source?.kind === 'workspace' ? source.path.split('/').pop() : alt || undefined
	);
	async function load(src: string) {
		if (await requestImage(src)) requested = true;
		else failed = true;
	}
	/** Trusts the host for good; when that can't be saved, this image still loads once. */
	async function alwaysLoad({ src, host }: { src: string; host: string }) {
		proxyFailed = false;
		if (!(await trustedHosts?.set(host, true))) await load(src);
	}
	function onerror(event: Event) {
		// A late error of an <img> that is already gone says nothing about what shows now.
		if ((event.currentTarget as HTMLImageElement).getAttribute('src') !== displaySrc) return;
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
		: 'border border-border/60'} {small ? 'mx-auto' : ''}"
	style:aspect-ratio={small && natural ? natural.w / natural.h : ratio}
	style:max-width={small && natural ? `${natural.w}px` : undefined}
	bind:clientWidth={figureWidth}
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
				onload={() => img && markLoaded(img)}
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
		<ImageViewer bind:open={viewing} src={displaySrc} {alt} filename={viewerName} />
	{:else if source?.kind === 'remote' && !failed}
		<!-- The load button's hit area covers the whole placeholder; "Always load" sits above it. -->
		<div
			class="group relative flex size-full flex-col items-center justify-center gap-2 p-4 text-center text-muted-foreground transition-colors hover:bg-accent/50 hover:text-foreground"
		>
			<ImageIcon class="size-6" aria-hidden="true" />
			{#if alt}<span class="line-clamp-2 text-sm font-medium text-pretty text-foreground"
					>{alt}</span
				>{/if}
			<button
				type="button"
				class="inline-flex max-w-full cursor-pointer items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-xs font-medium wrap-anywhere text-primary-foreground shadow-xs transition-colors group-hover:bg-primary/90 after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset"
				aria-label={loadLabel}
				onclick={() => load(source.src)}
				><DownloadIcon class="size-3.5 shrink-0" aria-hidden="true" />Load from {source.host}</button
			>
			{#if trustedHosts}
				<button
					type="button"
					class="relative z-10 cursor-pointer rounded-sm text-xs wrap-anywhere underline-offset-2 hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
					onclick={() => alwaysLoad(source)}>Always load from this site</button
				>
			{/if}
		</div>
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
