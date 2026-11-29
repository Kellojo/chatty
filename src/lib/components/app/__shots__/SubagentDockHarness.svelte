<script lang="ts">
	// Screenshot harness (subagent-dock-shots.svelte.spec.ts): a chat pane laid out like
	// ChatView's, with the real timeline, queued messages and the subagent dock.
	import { setChatViewContext } from '$lib/components/app/chat-view-context.js';
	import MessageTimeline from '$lib/components/app/MessageTimeline.svelte';
	import QueuedMessages from '$lib/components/app/QueuedMessages.svelte';
	import SubagentDock from '$lib/components/app/SubagentDock.svelte';
	import { workingSubagents } from '$lib/subagent-overview.js';
	import type { QueuedMessage, UIMessage } from '$lib/types.js';

	let {
		messages,
		streaming,
		queued = [],
		height = 800
	}: {
		messages: UIMessage[];
		streaming: boolean;
		queued?: QueuedMessage[];
		height?: number;
	} = $props();

	let scrollEl = $state<HTMLElement | null>(null);

	setChatViewContext(() => ({
		conversationId: 'chat-1',
		codingEnvironments: [],
		codingAgents: []
	}));

	const lastAssistant = $derived(messages.findLast((m) => m.role === 'assistant'));
	const calls = $derived(
		workingSubagents(messages, streaming ? (lastAssistant?.id ?? null) : null)
	);
</script>

<div
	class="flex flex-col bg-background text-foreground"
	style="height:{height}px;--sidebar-inset:0px"
>
	<div class="flex h-12 shrink-0 items-center border-b px-4 text-sm font-medium">
		Cabinet fan cooling for the NAS
	</div>
	<div class="@container/chat relative flex min-h-0 flex-1 flex-col">
		<div bind:this={scrollEl} class="min-h-0 flex-1 overflow-y-auto">
			<MessageTimeline {messages} {streaming} conversationId="chat-1" />
		</div>
		<SubagentDock
			{calls}
			conversationId="chat-1"
			{scrollEl}
			class="message-rail-right absolute top-8 z-10 hidden @min-[60rem]/chat:flex"
		/>
	</div>
	<div class="mx-auto w-full max-w-3xl px-4 pb-4">
		{#if queued.length > 0}
			<QueuedMessages
				items={queued}
				busy={streaming}
				onsendnow={() => {}}
				onedit={() => {}}
				onremove={() => {}}
				onresume={() => {}}
			/>
		{/if}
		<div
			class="rounded-3xl border border-input bg-background px-4 pt-3 pb-12 text-sm text-muted-foreground shadow-xs"
		>
			Queue a follow-up message…
		</div>
	</div>
</div>
