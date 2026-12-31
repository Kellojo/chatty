<script lang="ts">
	import type { Component } from 'svelte';
	import type { ElementNode } from '@openuidev/lang-core';
	import { getOpenUIRuntime } from '../context.js';
	import { isPendingToolResult } from '$lib/openui/tool-results.js';
	import { payload } from './values.js';
	import { setWidgetIssue } from '$lib/components/ai/markdown/widget-issue.js';

	/**
	 * Shows one of the app's rich widgets (weather, map, events, …) for an
	 * OpenUI component. The widgets read a JSON payload (they were once fenced
	 * code blocks of it) and normalize it tolerantly, so the props are handed
	 * over as that JSON.
	 */
	let {
		widget: Widget,
		node,
		keys,
		code,
		pending = false
	}: {
		widget: Component<{ code: string; isIncomplete: boolean }>;
		node: ElementNode;
		/** The props that make up the payload… */
		keys?: string[];
		/** …or the payload itself. */
		code?: string;
		/** Its data is still on the way (a tool result the reply hasn't got yet). */
		pending?: boolean;
	} = $props();

	const runtime = getOpenUIRuntime();
	// A widget that can't read its data says why in its own card, instead of the warning row too.
	setWidgetIssue({
		get reason() {
			return runtime.issueFor(node);
		},
		claim: () => runtime.claimIssue(node)
	});
	const json = $derived(code ?? payload(node.props, keys ?? []));
	// An `@Tool(…)` whose result may still arrive: the widget shows its loading state.
	const waiting = $derived(pending || Object.values(node.props).some(isPendingToolResult));
</script>

<!-- The widgets space themselves for prose (my-4); in a layout the layout's gap does. -->
<!-- h-full lets a widget fill a stretched Grid cell, so side-by-side widgets match heights;
     in a Col (auto height) it resolves to auto and changes nothing. -->
<!-- No result for its `@Tool(…)`: the program's warning names the cause, so no "Could not render" card too. -->
{#if !runtime.missingToolResult(node)}
	<div class="widget-bridge h-full min-w-0 [&>section]:my-0 [&>section]:h-full">
		<Widget code={json} isIncomplete={runtime.isPartial(node) || waiting} />
	</div>
{/if}

<style>
	/*
	 * Inside a Card the widget is a section of that card, not a card in a card:
	 * its own frame goes and it runs to the card's edges (the Card's p-4), so
	 * its header lines up with the Card's title and its hero bleeds like one.
	 * Files side by side keep their frames, which tell them apart.
	 */
	:global([data-openui-card])
		.widget-bridge:not(:global([data-openui-files='several'] > * > *)):has(
			> :global([data-widget-card])
		) {
		margin-inline: -1rem;
	}
	:global([data-openui-card])
		.widget-bridge:not(:global([data-openui-files='several'] > * > *))
		> :global([data-widget-card]) {
		border-inline-width: 0;
		border-bottom-width: 0;
		border-radius: 0;
		box-shadow: none;
		background: transparent;
	}
</style>
