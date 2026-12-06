<script lang="ts">
	import MealplanWidget from '$lib/components/ai/markdown/mealplan-widget.svelte';
	import type { OpenUIComponentProps } from '../context.js';
	import WidgetBridge from './widget-bridge.svelte';

	let { node }: OpenUIComponentProps = $props();
</script>

<WidgetBridge widget={MealplanWidget} {node} keys={['items', 'from', 'to', 'title']} />
