<script lang="ts">
	import { toast } from 'svelte-sonner';
	import CheckIcon from '@lucide/svelte/icons/check';
	import CodeIcon from '@lucide/svelte/icons/code';
	import CopyIcon from '@lucide/svelte/icons/copy';
	import InfoIcon from '@lucide/svelte/icons/info';
	import LinkIcon from '@lucide/svelte/icons/link';
	import OpenUIRenderer from '$lib/components/openui/openui-renderer.svelte';
	import type { GalleryExample } from '$lib/openui/gallery.js';

	/**
	 * One example program of the Interactive UI gallery: rendered like a chat
	 * reply's fence once it nears the viewport (a page of renderers stays
	 * cheap), with its source a click away. Buttons that would reply only say
	 * what they would send.
	 */
	let { example, eager = false }: { example: GalleryExample; eager?: boolean } = $props();

	let host = $state<HTMLElement | null>(null);
	let visible = $state(false);
	let showSource = $state(false);

	/**
	 * Every example renders up front with `?all` in the URL (for screenshots of
	 * the whole page), and the one a link points at renders straight away.
	 */
	const forced = () =>
		eager ||
		new URLSearchParams(location.search).has('all') ||
		decodeURIComponent(location.hash.slice(1)) === example.id;

	$effect(() => {
		if (visible || !host) return;
		if (forced() || typeof IntersectionObserver === 'undefined') {
			visible = true;
			return;
		}
		// No root: intersections are with the viewport, whichever element (the
		// page or a scrolling panel) does the scrolling.
		const observer = new IntersectionObserver(
			(entries) => {
				if (entries.some((e) => e.isIntersecting)) {
					visible = true;
					observer.disconnect();
				}
			},
			{ rootMargin: '600px 0px' }
		);
		observer.observe(host);
		const onHash = () => {
			if (forced()) visible = true;
		};
		window.addEventListener('hashchange', onHash);
		return () => {
			observer.disconnect();
			window.removeEventListener('hashchange', onHash);
		};
	});

	const sourceId = $derived(`${example.id}-source`);

	let copied = $state(false);
	let copiedTimer: ReturnType<typeof setTimeout> | undefined;
	/** Copies the program as a fence, ready to paste into a chat or a skill. */
	async function copySource() {
		try {
			await navigator.clipboard.writeText(['```openui', example.program, '```'].join('\n'));
			copied = true;
			clearTimeout(copiedTimer);
			copiedTimer = setTimeout(() => (copied = false), 1500);
		} catch {
			toast.error('Couldn’t copy to the clipboard');
		}
	}
</script>

<article
	id={example.id}
	class="flex min-w-0 scroll-mt-28 flex-col overflow-hidden rounded-xl border border-border/60"
	data-gallery-example={example.id}
>
	<!-- The note runs under the buttons too, the full width of the card. -->
	<header
		class="flex min-w-0 flex-wrap items-start gap-x-1 gap-y-1 border-b border-border/60 bg-muted/30 px-3 py-2"
	>
		<h4 class="min-w-0 flex-1 pt-1 pr-3 text-sm font-medium break-words">{example.name}</h4>
		<a
			href="#{example.id}"
			class="shrink-0 rounded-md p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
			aria-label="Link to {example.name}"
			title="Link to this example"
		>
			<LinkIcon class="size-3.5" aria-hidden="true" />
		</a>
		<button
			type="button"
			class="shrink-0 rounded-md p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
			aria-label={copied ? 'Copied' : `Copy the source of ${example.name}`}
			title="Copy as an openui fence"
			onclick={copySource}
		>
			{#if copied}
				<CheckIcon class="size-3.5 text-success-foreground" aria-hidden="true" />
			{:else}
				<CopyIcon class="size-3.5" aria-hidden="true" />
			{/if}
		</button>
		<button
			type="button"
			class="flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none aria-expanded:bg-accent aria-expanded:text-foreground"
			aria-expanded={showSource}
			aria-controls={sourceId}
			onclick={() => (showSource = !showSource)}
		>
			<CodeIcon class="size-3.5" aria-hidden="true" />
			Source
		</button>
		{#if example.note}
			<p
				class="flex basis-full items-start gap-1.5 text-[13px] text-pretty text-muted-foreground"
				data-gallery-note
			>
				<InfoIcon class="mt-0.5 size-3.5 shrink-0 opacity-70" aria-hidden="true" />
				<span class="min-w-0 break-words"
					><span class="sr-only">Gallery note: </span>{example.note}</span
				>
			</p>
		{/if}
	</header>

	{#if showSource}
		<pre
			id={sourceId}
			class="max-h-80 overflow-auto border-b border-border/60 bg-muted/60 p-3 font-mono text-[11px] leading-relaxed break-words whitespace-pre-wrap text-muted-foreground"
			data-gallery-source>{example.program}</pre>
	{/if}

	<div
		bind:this={host}
		class="min-w-0 bg-background p-3 sm:p-4 [&>*]:my-0"
		data-gallery-render
		data-gallery-frame={example.id}
		data-gallery-rendered={visible ? '' : undefined}
	>
		{#if visible}
			<OpenUIRenderer
				source={example.program}
				onAssistantMessage={(text) => toast.info(`Would send: “${text}”`)}
			/>
		{:else}
			<div class="h-24 animate-pulse rounded-lg bg-muted/40" aria-hidden="true"></div>
		{/if}
	</div>
</article>
