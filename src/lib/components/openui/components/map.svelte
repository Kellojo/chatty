<script lang="ts">
	import MapWidget from '$lib/components/ai/markdown/map-widget.svelte';
	import { toMapMarkers } from '$lib/openui/map-markers.js';
	import type { OpenUIComponentProps } from '../context.js';
	import { payload } from './values.js';
	import WidgetBridge from './widget-bridge.svelte';

	let { props, node }: OpenUIComponentProps = $props();

	// The markers as written, or `@Tool("search_places")`'s places as markers.
	const code = $derived(
		payload({ ...props, markers: toMapMarkers(props.markers) }, ['markers', 'title', 'route'])
	);
</script>

<WidgetBridge widget={MapWidget} {node} {code} />
