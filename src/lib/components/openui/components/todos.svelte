<script lang="ts">
	import TodosWidget from '$lib/components/ai/markdown/todos-widget.svelte';
	import type { OpenUIComponentProps } from '../context.js';
	import WidgetBridge from './widget-bridge.svelte';

	let { node }: OpenUIComponentProps = $props();
</script>

<WidgetBridge widget={TodosWidget} {node} keys={['items', 'title']} />
