<script lang="ts">
	// Screenshot harness (privacy-check-shots.svelte.spec.ts): a chat pane laid out like
	// ChatView's, with the real timeline, its privacy check rows and the thinking line.
	import { setChatViewContext } from '$lib/components/app/chat-view-context.js';
	import MessageTimeline from '$lib/components/app/MessageTimeline.svelte';
	import ThinkingIndicator from '$lib/components/app/ThinkingIndicator.svelte';
	import type { PrivacyCheck } from '$lib/private-data.js';
	import type { UIMessage } from '$lib/types.js';

	let {
		messages,
		checks,
		waiting = null,
		height = 800
	}: {
		messages: UIMessage[];
		checks: Record<string, PrivacyCheck>;
		/** The thinking line: false for none, null for plain "Thinking", else the check holding the turn. */
		waiting?: 'message' | 'reply' | null | false;
		height?: number;
	} = $props();

	setChatViewContext(() => ({
		conversationId: 'chat-1',
		codingEnvironments: [],
		codingAgents: []
	}));

	const now = Date.now();
	const times = $derived(new Map(messages.map((m, i) => [m.id, now - (9 - i) * 60_000])));
</script>

<div
	class="flex flex-col bg-background text-foreground"
	style="height:{height}px;--sidebar-inset:0px"
>
	<div class="flex h-12 shrink-0 items-center border-b px-4 text-sm font-medium">
		Insurance claim after the appointment
	</div>
	<div class="@container/chat relative flex min-h-0 flex-1 flex-col">
		<div class="min-h-0 flex-1 overflow-y-auto">
			<MessageTimeline
				{messages}
				streaming={false}
				conversationId="chat-1"
				messageTimes={times}
				privacyCheck={(id) => checks[id]}
			/>
			{#if waiting !== false}
				<ThinkingIndicator
					since={now - 2400}
					checking={waiting}
					class="mx-auto w-full max-w-3xl px-4 pb-4"
				/>
			{/if}
		</div>
	</div>
	<div class="mx-auto w-full max-w-3xl px-4 pb-4">
		<div class="rounded-2xl border bg-card px-4 py-3 text-sm text-muted-foreground shadow-xs">
			Ask anything…
		</div>
	</div>
</div>
