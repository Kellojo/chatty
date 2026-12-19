<script lang="ts">
	import ImageOffIcon from '@lucide/svelte/icons/image-off';
	import type { BoardItem } from '$lib/boards/items.js';
	import { imageSrc } from '../create.js';

	let { item, conversationId }: { item: BoardItem; conversationId: string } = $props();

	const src = $derived(imageSrc(conversationId, item.props));
	const alt = $derived(String(item.props.alt || item.props.title || 'Image'));
	let failed = $state(false);
	$effect(() => {
		void src;
		failed = false;
	});
</script>

<div class="size-full overflow-hidden rounded-xl border border-border bg-muted shadow-sm">
	{#if src && !failed}
		<img
			{src}
			{alt}
			draggable="false"
			loading="lazy"
			class="pointer-events-none block size-full object-cover"
			onerror={() => (failed = true)}
		/>
	{:else}
		<div
			class="flex size-full flex-col items-center justify-center gap-1.5 p-3 text-center text-xs text-muted-foreground"
		>
			<ImageOffIcon class="size-5" />
			<span class="line-clamp-2 font-medium">{item.props.title || item.props.alt || 'Image'}</span>
			<span>Image unavailable</span>
		</div>
	{/if}
</div>
