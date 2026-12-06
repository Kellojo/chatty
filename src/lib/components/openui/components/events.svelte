<script lang="ts">
	import EventsWidget from '$lib/components/ai/markdown/events-widget.svelte';
	import type { OpenUIComponentProps } from '../context.js';
	import WidgetBridge from './widget-bridge.svelte';

	let { node }: OpenUIComponentProps = $props();
</script>

<WidgetBridge widget={EventsWidget} {node} keys={['events', 'title']} />
