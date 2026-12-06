<script lang="ts">
	import CalcWidget from '$lib/components/ai/markdown/calc-widget.svelte';
	import type { OpenUIComponentProps } from '../context.js';
	import WidgetBridge from './widget-bridge.svelte';

	let { props, node }: OpenUIComponentProps<{ data?: unknown }> = $props();
</script>

<WidgetBridge widget={CalcWidget} {node} code={JSON.stringify(props.data ?? null)} />
