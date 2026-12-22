<script lang="ts">
	import { getAllContexts, hydrate, mount, onMount, unmount, untrack } from 'svelte';
	import { cn } from '$lib/utils.js';
	import { isAppHydrated } from '$lib/hydration.js';
	import {
		loadMarkdownEngine,
		markdownEngine,
		queueHydration,
		type MarkdownProps
	} from './markdown-engine.svelte.js';
	import { renderMarkdown } from './markdown-ssr.js';

	// Same props as markdown.svelte, which it renders. On a full page load the server's
	// HTML stays as it is until the engine has loaded, then the engine takes it over.
	const props: MarkdownProps = $props();

	const id = $props.id();
	const context = getAllContexts();
	/** Part of the first page: rendered by the server, taken over later. */
	const island = !isAppHydrated();
	// While hydrating, Svelte keeps the server's HTML whatever the value is, as long as
	// there is one.
	const html = untrack(() => renderMarkdown(props, { context, idPrefix: id })) || ' ';
	const initialContent = untrack(() => props.content);

	let host = $state<HTMLElement | null>(null);

	onMount(() => {
		if (!island) {
			void loadMarkdownEngine().catch(() => undefined);
			return;
		}
		let instance: Record<string, unknown> | undefined;
		let cancel: (() => void) | undefined;
		let destroyed = false;
		loadMarkdownEngine().then(
			(Engine) => {
				if (destroyed) return;
				cancel = queueHydration(() => {
					const target = host;
					if (!target) return;
					// A reply that grew meanwhile no longer matches the server's HTML.
					const matches = target.firstElementChild !== null && props.content === initialContent;
					if (!matches) target.textContent = '';
					instance = (matches ? hydrate : mount)(Engine, { target, props, context, intro: false });
				});
			},
			// Offline without the engine cached: the server's HTML stays readable.
			() => undefined
		);
		return () => {
			destroyed = true;
			cancel?.();
			if (instance) void unmount(instance);
		};
	});
</script>

{#if island}
	<div class="contents" bind:this={host}>
		<!-- svelte-ignore hydration_html_changed -->
		<!-- eslint-disable-next-line svelte/no-at-html-tags -- our own render of the Markdown component -->
		{@html html}
	</div>
{:else}
	{@const Engine = markdownEngine()}
	{#if Engine}
		<Engine {...props} />
	{:else}
		<!-- Only for a moment, right after the first page: the text as written. -->
		<div class={cn('wrap-anywhere whitespace-pre-wrap', props.class)}>{props.content}</div>
	{/if}
{/if}
