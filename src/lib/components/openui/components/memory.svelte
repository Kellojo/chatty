<script lang="ts">
	import MemoryWidget from '$lib/components/ai/markdown/memory-widget.svelte';
	import { getToolResultsContext, toolResults } from '$lib/openui/tool-results.js';
	import { getOpenUIRuntime, type OpenUIComponentProps } from '../context.js';
	import WidgetBridge from './widget-bridge.svelte';

	let { props, node }: OpenUIComponentProps<{ items?: unknown }> = $props();

	const MEMORY_WRITES = [
		'create_concept',
		'update_concept',
		'delete_concept',
		'remember_preference'
	];

	const runtime = getOpenUIRuntime();
	const results = getToolResultsContext();

	// Without items, the card shows the reply's own memory writes (one item each).
	const items = $derived(
		props.items ?? (results?.scope ? toolResults(results.scope.parts, MEMORY_WRITES) : [])
	);
	const pending = $derived(
		props.items == null &&
			Array.isArray(items) &&
			items.length === 0 &&
			(runtime.streaming || results?.streaming === true)
	);
</script>

<WidgetBridge
	widget={MemoryWidget}
	{node}
	code={JSON.stringify(Array.isArray(items) ? items : [items])}
	{pending}
/>
