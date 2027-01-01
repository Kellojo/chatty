<script lang="ts">
	import FlightsWidget from '$lib/components/ai/markdown/flights-widget.svelte';
	import type { OpenUIComponentProps } from '../context.js';
	import WidgetBridge from './widget-bridge.svelte';

	let { node }: OpenUIComponentProps = $props();
</script>

<WidgetBridge widget={FlightsWidget} {node} keys={['flights', 'title']} />
