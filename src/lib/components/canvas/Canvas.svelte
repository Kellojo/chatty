<script lang="ts">
	// The canvas for a conversation: opens (or creates) its board, then shows the editor. Fills its
	// positioned parent; ChatView draws its top bar and composer over it.
	import LoaderCircleIcon from '@lucide/svelte/icons/loader-circle';
	import { Button } from '$lib/components/ui/button/index.js';
	import * as Tooltip from '$lib/components/ui/tooltip/index.js';
	import type { BoardSnapshot } from '$lib/boards/items.js';
	import { CONVERSATIONS_KEY } from '$lib/load-keys.js';
	import { scheduleInvalidate } from '$lib/state/invalidate-when-idle.js';
	import BoardEditor from './BoardEditor.svelte';
	import type { CanvasSession } from './canvas-session.svelte.js';

	let {
		conversationId,
		initialBoard,
		session
	}: {
		conversationId: string;
		initialBoard: BoardSnapshot | null;
		session: CanvasSession;
	} = $props();

	let created = $state<BoardSnapshot | null>(null);
	let error = $state<string | null>(null);
	const board = $derived(
		initialBoard?.conversationId === conversationId
			? initialBoard
			: created?.conversationId === conversationId
				? created
				: null
	);

	async function open() {
		error = null;
		try {
			const res = await fetch('/api/boards', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ conversationId })
			});
			if (!res.ok) {
				let message = `HTTP ${res.status}`;
				try {
					message = ((await res.json()) as { message?: string }).message ?? message;
				} catch {
					// Not JSON.
				}
				throw new Error(message);
			}
			created = (await res.json()) as BoardSnapshot;
			// The sidebar shows a board icon for conversations with a board.
			void scheduleInvalidate(CONVERSATIONS_KEY);
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		}
	}

	$effect(() => {
		if (!board && !error) void open();
	});
</script>

<Tooltip.Provider delayDuration={400}>
	{#if board}
		{#key board.id}
			<BoardEditor snapshot={board} {conversationId} {session} />
		{/key}
	{:else}
		<div class="canvas-dots absolute inset-0 flex items-center justify-center bg-background">
			{#if error}
				<div class="flex flex-col items-center gap-3 text-sm text-muted-foreground">
					<p>Couldn't open the canvas: {error}</p>
					<Button variant="outline" size="sm" onclick={() => void open()}>Try again</Button>
				</div>
			{:else}
				<LoaderCircleIcon
					class="size-5 animate-spin text-muted-foreground"
					aria-label="Opening the canvas"
				/>
			{/if}
		</div>
	{/if}
</Tooltip.Provider>

<style>
	.canvas-dots {
		background-image: radial-gradient(
			color-mix(in oklch, var(--foreground) 14%, transparent) 1.1px,
			transparent 1.2px
		);
		background-size: 22px 22px;
	}
</style>
