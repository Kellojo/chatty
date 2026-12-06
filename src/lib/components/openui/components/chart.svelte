<script lang="ts">
	import ChartWidget from '$lib/components/ai/markdown/chart-widget.svelte';
	import type { OpenUIComponentProps } from '../context.js';
	import WidgetBridge from './widget-bridge.svelte';

	let { node }: OpenUIComponentProps = $props();
</script>

<WidgetBridge widget={ChartWidget} {node} keys={['type', 'title', 'labels', 'datasets']} />
