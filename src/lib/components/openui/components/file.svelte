<script lang="ts">
	import FileWidget from '$lib/components/ai/markdown/file-widget.svelte';
	import type { OpenUIComponentProps } from '../context.js';
	import WidgetBridge from './widget-bridge.svelte';

	let { node }: OpenUIComponentProps = $props();
</script>

<WidgetBridge widget={FileWidget} {node} keys={['name', 'path']} />
