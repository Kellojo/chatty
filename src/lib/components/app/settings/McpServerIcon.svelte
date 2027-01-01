<script lang="ts">
	import type { Component } from 'svelte';
	import { suggestionForUrl } from '$lib/mcp-suggestions.js';
	import McpSuggestionIcon from './McpSuggestionIcon.svelte';

	let {
		server,
		fallback: Fallback
	}: {
		server: { id: string; url: string | null };
		/** Shown for servers without an address, or whose site has no icon. */
		fallback: Component<{ class?: string }>;
	} = $props();

	const suggestion = $derived(suggestionForUrl(server.url));
	const src = $derived(server.url ? `/api/mcp-servers/${server.id}/icon` : null);
	/** The address whose favicon didn't load. */
	let failed = $state<string | null>(null);

	/** An icon that already failed during SSR, before `onerror` was attached, falls back too. */
	function checkIcon(img: HTMLImageElement) {
		if (img.complete && img.naturalWidth === 0) failed = src;
	}
</script>

{#if suggestion}
	<McpSuggestionIcon id={suggestion.id} />
{:else if src && failed !== src}
	<img
		{src}
		alt=""
		class="size-4 rounded-[4px] object-contain"
		loading="lazy"
		decoding="async"
		onerror={() => (failed = src)}
		{@attach checkIcon}
	/>
{:else}
	<Fallback class="size-4" />
{/if}
