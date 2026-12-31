<script lang="ts">
	import ImageIcon from '@lucide/svelte/icons/image';
	import ImageOffIcon from '@lucide/svelte/icons/image-off';
	import type { ImageWidth } from '$lib/boards/image-widths.js';
	import type { BoardItem } from '$lib/boards/items.js';
	import { normalizeImageUrl } from '$lib/components/ai/markdown/image-url.js';
	import { requestImage } from '$lib/components/ai/markdown/request-image.js';
	import { Button } from '$lib/components/ui/button/index.js';
	import { getTrustedImageHosts } from '$lib/state/trusted-image-hosts.svelte.js';
	import { imageSrc } from '../create.js';

	let {
		item,
		conversationId,
		width
	}: {
		item: BoardItem;
		conversationId: string;
		/** Shows a copy at most this wide instead of the full-size image. */
		width?: ImageWidth;
	} = $props();

	const trustedHosts = getTrustedImageHosts();
	const src = $derived(imageSrc(conversationId, item.props, width));
	/** The image's own URL when it is a remote one, which the image proxy may refuse to load. */
	const remote = $derived(item.props.attachmentId ? null : normalizeImageUrl(item.props.src));
	const host = $derived(remote ? new URL(remote).hostname : null);
	/** Whether the server knows the host is trusted, so the proxy will serve its images. */
	const trusted = $derived(!!host && !!trustedHosts?.isSaved(host));
	const name = $derived(String(item.props.title || item.props.alt || 'Image'));
	const alt = $derived(String(item.props.alt || item.props.title || 'Image'));

	/** The user asked for this image, and the proxy may load it now. */
	let requested = $state(false);
	/** The proxy (or the attachment) didn't load. */
	let failed = $state(false);
	/** The load the user asked for didn't work either. */
	let requestFailed = $state(false);
	const displaySrc = $derived.by(() => {
		if (requested) return requestFailed ? null : src;
		return failed ? null : src;
	});

	$effect(() => {
		void src;
		requested = false;
		requestFailed = false;
	});
	// Trusting a host, here or on another item, lets the proxy try again.
	$effect(() => {
		void src;
		void trusted;
		failed = false;
	});

	async function load() {
		const url = remote;
		if (!url) return;
		const ok = await requestImage(url);
		if (remote !== url) return;
		requested = true;
		requestFailed = !ok;
	}
	/** Trusts the host for good; when that can't be saved, this image still loads once. */
	async function trustHost(h: string) {
		if (!(await trustedHosts?.set(h, true))) await load();
	}
	function onerror() {
		if (requested) requestFailed = true;
		else failed = true;
	}
</script>

<div class="size-full overflow-hidden rounded-xl border border-border bg-muted shadow-sm">
	{#if displaySrc}
		<img
			src={displaySrc}
			{alt}
			draggable="false"
			loading="lazy"
			referrerpolicy="no-referrer"
			class="pointer-events-none block size-full object-cover"
			{onerror}
		/>
	{:else}
		<div
			class="flex size-full flex-col items-center justify-center gap-1.5 p-3 text-center text-xs text-muted-foreground"
		>
			{#if host && !requestFailed}
				<ImageIcon class="size-5 shrink-0" aria-hidden="true" />
				<span class="line-clamp-2 font-medium">{name}</span>
				<span class="line-clamp-2 wrap-anywhere"
					>{trusted ? `Couldn't load from ${host}` : `Blocked: ${host}`}</span
				>
				<div class="flex flex-wrap justify-center gap-1.5" data-canvas-ignore>
					<Button size="sm" variant="secondary" aria-label="Load {name} from {host}" onclick={load}
						>Load</Button
					>
					{#if trustedHosts && !trusted}
						<Button
							size="sm"
							variant="ghost"
							aria-label="Trust {host} and always load its images"
							onclick={() => trustHost(host)}>Trust host</Button
						>
					{/if}
				</div>
			{:else}
				<ImageOffIcon class="size-5 shrink-0" aria-hidden="true" />
				<span class="line-clamp-2 font-medium">{name}</span>
				<span>Image unavailable</span>
			{/if}
		</div>
	{/if}
</div>
