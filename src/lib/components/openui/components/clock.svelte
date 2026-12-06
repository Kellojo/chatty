<script lang="ts">
	import ClockWidget from '$lib/components/ai/markdown/clock-widget.svelte';
	import type { OpenUIComponentProps } from '../context.js';
	import WidgetBridge from './widget-bridge.svelte';

	let { props, node }: OpenUIComponentProps<{ data?: unknown }> = $props();

	// A now/convert result (`@Tool("now")`) holds the card's payload under `clock`.
	const clock = $derived.by(() => {
		const data = props.data as { clock?: unknown } | null | undefined;
		return typeof data?.clock === 'object' && data.clock !== null ? data.clock : data;
	});
</script>

<WidgetBridge widget={ClockWidget} {node} code={JSON.stringify(clock ?? null)} />
