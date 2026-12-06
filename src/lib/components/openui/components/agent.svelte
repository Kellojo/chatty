<script lang="ts">
	import AgentWidget from '$lib/components/ai/markdown/agent-widget.svelte';
	import type { OpenUIComponentProps } from '../context.js';
	import WidgetBridge from './widget-bridge.svelte';

	let { props, node }: OpenUIComponentProps<{ data?: unknown }> = $props();
</script>

<WidgetBridge widget={AgentWidget} {node} code={JSON.stringify(props.data ?? null)} />
