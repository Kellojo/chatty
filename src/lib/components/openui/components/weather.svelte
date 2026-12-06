<script lang="ts">
	import WeatherWidget from '$lib/components/ai/markdown/weather-widget.svelte';
	import type { OpenUIComponentProps } from '../context.js';
	import WidgetBridge from './widget-bridge.svelte';

	let { props, node }: OpenUIComponentProps<{ data?: unknown }> = $props();
</script>

<WidgetBridge widget={WeatherWidget} {node} code={JSON.stringify(props.data ?? null)} />
