<script lang="ts">
	import { onMount } from 'svelte';
	import { mode } from 'mode-watcher';
	import CodeIcon from '@lucide/svelte/icons/code';
	import { getOpenUIRuntime, safeUrl, type OpenUIComponentProps } from '../../context.js';
	import { num, str } from '../values.js';
	import {
		HTML_VIEW_INITIAL_HEIGHT,
		HTML_VIEW_MESSAGE,
		clampHtmlViewHeight,
		rememberHeight,
		rememberedHeight,
		frameNonce,
		htmlViewDocument,
		loadFrameFont,
		readTheme
	} from './html-view.js';

	let { props }: OpenUIComponentProps<{ html?: unknown; height?: unknown; title?: unknown }> =
		$props();

	const runtime = getOpenUIRuntime();
	const title = $derived(str(props.title)?.trim() || 'HTML view');
	const fixed = $derived.by(() => {
		const h = num(props.height);
		return h !== undefined && h > 0 ? clampHtmlViewHeight(h) : null;
	});

	let frame = $state<HTMLIFrameElement | null>(null);
	const html = $derived(str(props.html) ?? '');
	/**
	 * The content's height as the frame last reported it. A remount starts from
	 * the height this HTML had before, so a reply doesn't jump on re-render.
	 */
	let measured = $state<number | null>(null);
	$effect.pre(() => {
		const known = rememberedHeight(html);
		if (known !== undefined) measured = known;
	});
	/** The frame shows once it has reported a height, so it never shows at the wrong size. */
	let ready = $state(false);
	/** The document is built in the browser only (it reads the theme and parses the HTML). */
	let nonce = $state<string | null>(null);
	/** The embedded app font: `undefined` while it loads, `null` if it can't. */
	let font = $state<string | null | undefined>(undefined);
	onMount(() => {
		nonce = frameNonce();
		loadFrameFont().then((f) => (font = f));
	});

	/** While the program streams, the last complete document stays up. */
	let shown = $state<string | null>(null);
	$effect(() => {
		if (!nonce || font === undefined || runtime.streaming) return;
		shown = htmlViewDocument(html, { ...readTheme(mode.current === 'dark'), font }, nonce);
	});
	const height = $derived(fixed ?? measured ?? HTML_VIEW_INITIAL_HEIGHT);

	function onMessage(event: MessageEvent) {
		if (!frame || event.source !== frame.contentWindow) return;
		const data = event.data as { type?: unknown; height?: unknown; open?: unknown } | null;
		if (data?.type !== HTML_VIEW_MESSAGE) return;
		if (typeof data.height === 'number' && Number.isFinite(data.height) && data.height >= 0) {
			measured = clampHtmlViewHeight(data.height);
			rememberHeight(html, measured);
			ready = true;
		}
		const url = safeUrl(data.open);
		if (url) runtime.openUrl(url);
	}
</script>

<svelte:window onmessage={onMessage} />

<!-- The 1px border sits outside the content's height, so it never clips it. -->
<div
	data-openui-html-view
	class="relative w-full min-w-0 overflow-hidden rounded-xl border border-border/60"
	style:height="{height + 2}px"
>
	{#if shown}
		<iframe
			bind:this={frame}
			{title}
			srcdoc={shown}
			sandbox="allow-scripts"
			referrerpolicy="no-referrer"
			class="block size-full border-0 bg-transparent transition-opacity duration-200 {ready || fixed
				? 'opacity-100'
				: 'opacity-0'}"
		></iframe>
	{/if}
	{#if !shown && runtime.streaming}
		<div
			class="absolute inset-0 flex items-center justify-center gap-2 text-xs text-muted-foreground"
			role="status"
		>
			<CodeIcon class="size-3.5" aria-hidden="true" />
			Preparing {title}…
		</div>
	{:else if !ready && !fixed}
		<div class="absolute inset-0 animate-pulse bg-muted/40" aria-hidden="true"></div>
	{/if}
</div>
