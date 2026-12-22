<script lang="ts">
	// Test-only: image items under the app's trusted hosts, as the layout provides them.
	import type { BoardItem } from '$lib/boards/items.js';
	import {
		setTrustedImageHosts,
		type TrustedImageHosts
	} from '$lib/state/trusted-image-hosts.svelte.js';
	import ImageItem from './ImageItem.svelte';

	let { items, hosts }: { items: BoardItem[]; hosts: TrustedImageHosts } = $props();

	// svelte-ignore state_referenced_locally
	setTrustedImageHosts(hosts);
</script>

{#each items as item (item.id)}
	<div style="width: 330px; height: 185px"><ImageItem {item} conversationId="c1" /></div>
{/each}
