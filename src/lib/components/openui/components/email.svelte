<script lang="ts">
	import EmailWidget from '$lib/components/ai/markdown/email-widget.svelte';
	import type { OpenUIComponentProps } from '../context.js';
	import WidgetBridge from './widget-bridge.svelte';

	let { node }: OpenUIComponentProps = $props();
</script>

<WidgetBridge widget={EmailWidget} {node} keys={['emails', 'title']} />
