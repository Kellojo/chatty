<script lang="ts">
	// Screenshot harness (subagent-card-shots.svelte.spec.ts): a chat pane laid out like
	// ChatView's, with the real timeline, queued messages and the subagent card.
	import { setChatViewContext } from '$lib/components/app/chat-view-context.js';
	import MessageTimeline from '$lib/components/app/MessageTimeline.svelte';
	import QueuedMessages from '$lib/components/app/QueuedMessages.svelte';
	import SubagentCard from '$lib/components/app/SubagentCard.svelte';
	import {
		setToolImageSource,
		type ToolImageSource
	} from '$lib/components/ai/tool-call-card/tool-output-context.js';
	import { currentSubagents } from '$lib/subagent-overview.js';
	import type { QueuedMessage, UIMessage } from '$lib/types.js';

	let {
		messages,
		streaming,
		queued = [],
		height = 800,
		imageSource = () => null
	}: {
		messages: UIMessage[];
		streaming: boolean;
		queued?: QueuedMessage[];
		height?: number;
		imageSource?: ToolImageSource;
	} = $props();

	let scrollEl = $state<HTMLElement | null>(null);

	setToolImageSource((id) => imageSource(id));
	setChatViewContext(() => ({
		conversationId: 'chat-1',
		codingEnvironments: [],
		codingAgents: []
	}));

	const lastAssistant = $derived(messages.findLast((m) => m.role === 'assistant'));
	const calls = $derived(
		currentSubagents(messages, streaming ? (lastAssistant?.id ?? null) : null)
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
	</div>
	<div class="relative mx-auto w-full max-w-3xl px-4 pb-4">
		<SubagentCard {calls} conversationId="chat-1" {scrollEl} />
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
