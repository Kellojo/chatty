<script lang="ts">
	import type { Snippet } from 'svelte';
	import XIcon from '@lucide/svelte/icons/x';
	import { Button } from '$lib/components/ui/button/index.js';

	/**
	 * The canvas's chat drawer: the full transcript, a 380px panel on the right (a bottom sheet on
	 * phones). The transcript mounts when the drawer first opens, as a long one with its images and
	 * pages takes memory phones need for the board, and stays mounted from then on so it keeps its
	 * scroll state. ChatView's one composer moves over its foot while it is open, so `footHeight`
	 * keeps the room for it.
	 */
	let {
		open,
		footHeight = 0,
		onclose,
		children
	}: {
		open: boolean;
		footHeight?: number;
		onclose: () => void;
		children: Snippet;
	} = $props();

	let opened = $state(false);
	$effect(() => {
		if (open) opened = true;
	});
</script>

<!-- --sidebar-inset: 0 stops center-in-viewport from shifting the column inside the panel. -->
<aside
	class="absolute z-30 flex flex-col border-border bg-background shadow-xl transition-[translate,visibility] duration-200 ease-out max-sm:inset-x-0 max-sm:top-[18%] max-sm:bottom-0 max-sm:rounded-t-2xl max-sm:border-t sm:top-12 sm:right-0 sm:bottom-0 sm:w-[380px] sm:border-l md:top-14 {open
		? ''
		: 'invisible max-sm:translate-y-full sm:translate-x-full'}"
	style="--sidebar-inset: 0px"
	aria-label="Chat"
	inert={!open}
>
	<div class="flex h-11 shrink-0 items-center justify-between border-b pr-1.5 pl-4">
		<h2 class="text-sm font-medium">Chat</h2>
		<Button variant="ghost" size="icon" class="size-8" aria-label="Close chat" onclick={onclose}>
			<XIcon class="size-4" />
		</Button>
	</div>
	<div class="relative flex min-h-0 flex-1 flex-col">
		{#if open || opened}
			{@render children()}
		{/if}
	</div>
	<div class="shrink-0" style="height: {footHeight}px" aria-hidden="true"></div>
</aside>
