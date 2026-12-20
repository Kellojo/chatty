<script lang="ts">
	// An HTML page a coding agent published with T3 Code's `html_render` tool,
	// shown inline in the reply. The page runs sandboxed on an opaque origin
	// (see HTML_RENDER_CSP); Chatty sends it the theme and it reports its height
	// and the links it wants opened, using T3 Code's host protocol.
	import { mode } from 'mode-watcher';
	import LinkSafetyModal from '$lib/components/ai/markdown/link-safety-modal.svelte';
	import { currentHostContext } from './html-render-theme.js';
	import {
		HTML_RENDER_MAX_FIT_HEIGHT,
		OPEN_LINK_METHOD,
		SIZE_CHANGED_METHOD,
		clampHtmlRenderHeight,
		htmlRenderHeightAt,
		readHtmlRender
	} from '$lib/html-render.js';

	type Props = {
		conversationId: string;
		part: {
			type: string;
			toolName?: string;
			toolCallId?: string;
			state?: string;
			input?: unknown;
			output?: unknown;
		};
	};

	let { conversationId, part }: Props = $props();

	const ref = $derived(readHtmlRender(part));
	const src = $derived(
		`/api/coding/tasks/${encodeURIComponent(conversationId)}/html?call=${encodeURIComponent(part.toolCallId ?? '')}`
	);

	let frame = $state<HTMLIFrameElement | null>(null);
	let width = $state(0);
	let reported = $state<number | null>(null);
	let loaded = $state(false);
	let pendingLink = $state<string | null>(null);

	const height = $derived(reported ?? (ref ? htmlRenderHeightAt(ref, width) : 0));

	function sendTheme() {
		const win = frame?.contentWindow;
		if (!win) return;
		// The page has an opaque origin, so it can only be addressed as '*'.
		win.postMessage(currentHostContext(mode.current === 'dark'), '*');
	}

	// Re-theme when the mode changes, once the new theme's CSS applies.
	$effect(() => {
		void mode.current;
		if (!loaded) return;
		const id = requestAnimationFrame(sendTheme);
		return () => cancelAnimationFrame(id);
	});

	function onMessage(event: MessageEvent) {
		if (!frame || event.source !== frame.contentWindow) return;
		const data = event.data as { jsonrpc?: unknown; method?: unknown; params?: unknown };
		if (!data || data.jsonrpc !== '2.0') return;
		const params = (data.params ?? {}) as Record<string, unknown>;
		if (data.method === SIZE_CHANGED_METHOD) {
			const h = params.height;
			if (typeof h === 'number' && Number.isFinite(h) && h > 0) {
				reported = clampHtmlRenderHeight(h, HTML_RENDER_MAX_FIT_HEIGHT);
			}
		} else if (data.method === OPEN_LINK_METHOD && typeof params.url === 'string') {
			let url: URL;
			try {
				url = new URL(params.url);
			} catch {
				return;
			}
			if (url.protocol === 'http:' || url.protocol === 'https:') pendingLink = url.href;
		}
	}

	function onLoad() {
		loaded = true;
		sendTheme();
	}
</script>

<svelte:window onmessage={onMessage} />

{#if ref}
	<div class="relative w-full" bind:clientWidth={width} style:height="{height}px">
		{#if !loaded}
			<div class="absolute inset-0 animate-pulse rounded-lg bg-muted/40"></div>
		{/if}
		<iframe
			bind:this={frame}
			{src}
			title={ref.title}
			sandbox="allow-scripts allow-forms allow-downloads"
			referrerpolicy="no-referrer"
			loading="lazy"
			onload={onLoad}
			class="block size-full border-0 bg-transparent transition-opacity"
			class:opacity-0={!loaded}
		></iframe>
	</div>
	<LinkSafetyModal
		url={pendingLink ?? ''}
		isOpen={pendingLink !== null}
		onClose={() => (pendingLink = null)}
		onConfirm={() => {
			if (pendingLink) window.open(pendingLink, '_blank', 'noopener,noreferrer');
			pendingLink = null;
		}}
	/>
{/if}
