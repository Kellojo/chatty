<script lang="ts">
	import LinksWidget from '$lib/components/ai/markdown/links-widget.svelte';
	import type { OpenUIComponentProps } from '../context.js';
	import WidgetBridge from './widget-bridge.svelte';
	import { arr, str } from './values.js';

	let { props, node }: OpenUIComponentProps<{ urls?: unknown; title?: unknown }> = $props();

	// The cards fill in from the conversation's tool results (the markdown's `sources` context).
	const code = $derived(
		JSON.stringify({
			title: str(props.title),
			// Bare URLs as the prompt asks; {url, title, …} objects are taken as they are.
			links: arr(props.urls).map((url) => (typeof url === 'string' ? { url } : url))
		})
	);
</script>

<WidgetBridge widget={LinksWidget} {node} {code} />
