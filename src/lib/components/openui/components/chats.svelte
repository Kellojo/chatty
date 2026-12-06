<script lang="ts">
	import ChatsWidget from '$lib/components/ai/markdown/chats-widget.svelte';
	import type { OpenUIComponentProps } from '../context.js';
	import WidgetBridge from './widget-bridge.svelte';

	let { node }: OpenUIComponentProps = $props();
</script>

<WidgetBridge widget={ChatsWidget} {node} keys={['chats', 'title']} />
