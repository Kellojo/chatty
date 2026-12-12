<script lang="ts">
	// CSP-safe replacement for streamdown's default image renderer.
	// The default emits inline onload/onerror attributes during SSR, which are
	// blocked by script-src (nonce mode), so we bind listeners via Svelte events.
	// Local screenshot paths arrive already rewritten to the coding relay URL
	// (see `urlTransform` in markdown.svelte), remote images a tool returned to
	// the image proxy, and relative paths to the chat's workspace files.
	import { onMount } from 'svelte';
	import { IMAGE_PROXY_PATH } from './image-url.js';
	import { cn } from '$lib/utils';
	import ImageViewer from '$lib/components/app/ImageViewer.svelte';

	type Props = {
		src?: string | null;
		alt?: string;
		class?: string;
	};

	let { src, alt = '', class: className }: Props = $props();

	/** Shown through the image proxy: when that fails, the image counts as blocked. */
	const proxied = $derived(!!src?.startsWith(`${IMAGE_PROXY_PATH}?`));

	// For relayed and proxied images, name the file rather than the relay URL.
	const fileName = $derived.by(() => {
		if (!src) return '';
		if (proxied) {
			const target = new URL(src, 'http://local').searchParams.get('url') ?? '';
			return (URL.canParse(target) && new URL(target).pathname.split('/').pop()) || src;
		}
		const workspaceFile = src.match(/^\/api\/chat\/[^/]+\/workspace-files\/(?:.*\/)?([^/?#]+)$/);
		if (workspaceFile) {
			try {
				return decodeURIComponent(workspaceFile[1]);
			} catch {
				return workspaceFile[1];
			}
		}
		if (!src.startsWith('/api/coding/')) return src;
		const path = new URL(src, 'http://local').searchParams.get('path');
		return path?.split(/[\\/]/).pop() ?? src;
	});

	let loaded = $state(false);
	let failed = $state(false);
	let open = $state(false);
	let imgEl = $state<HTMLImageElement | null>(null);

	onMount(() => {
		if (!imgEl) return;
		if (imgEl.complete) {
			if (imgEl.naturalWidth > 0) loaded = true;
			else failed = true;
		}
	});
</script>

{#if src && failed && proxied}
	<!-- Like streamdown's placeholder for a remote image it blocks. -->
	<span
		data-image-blocked
		class="my-4 inline-block rounded bg-muted px-3 py-1 text-sm text-muted-foreground"
	>
		[Image blocked: {alt || 'No description'}]
	</span>
{:else if !src || failed}
	<span
		class="my-4 inline-block rounded bg-muted px-3 py-1 text-sm text-muted-foreground"
		title={src ?? undefined}
	>
		Image not available: {alt || fileName}
	</span>
{:else}
	<!-- Capped in height so screenshots don't take over the chat; click to view full size. -->
	<button
		type="button"
		class="cursor-zoom-in rounded-lg focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
		aria-label={`View ${alt || fileName || 'image'} full size`}
		onclick={() => (open = true)}
	>
		<img
			bind:this={imgEl}
			{src}
			{alt}
			class={cn('my-4 max-h-96 w-auto max-w-full rounded-lg', className)}
			class:opacity-0={!loaded}
			onload={() => (loaded = true)}
			onerror={() => (failed = true)}
		/>
	</button>
	<ImageViewer bind:open {src} {alt} filename={fileName} />
{/if}
