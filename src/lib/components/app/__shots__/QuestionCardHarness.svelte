<script lang="ts">
	// Screenshot harness (question-card-shots.svelte.spec.ts): the bottom of a chat
	// pane laid out like ChatView's, with a pending question, queued messages and
	// the real composer.
	import {
		PromptInput,
		PromptInputTextarea,
		PromptInputActions
	} from '$lib/components/ai/prompt-input/index.js';
	import { Button } from '$lib/components/ui/button/index.js';
	import CodingPendingRequest from '$lib/components/app/CodingPendingRequest.svelte';
	import QueuedMessages from '$lib/components/app/QueuedMessages.svelte';
	import type { CodingPendingRequest as Request } from '$lib/coding-environments.js';
	import type { QueuedMessage } from '$lib/types.js';
	import MicIcon from '@lucide/svelte/icons/mic';
	import PaperclipIcon from '@lucide/svelte/icons/paperclip';
	import SquareIcon from '@lucide/svelte/icons/square';

	let {
		request,
		queued = [],
		agent = false,
		height = 800
	}: {
		request: Request;
		queued?: QueuedMessage[];
		/** An agent's ask_user question rather than a coding task's. */
		agent?: boolean;
		height?: number;
	} = $props();
</script>

<div
	class="flex flex-col bg-background text-foreground"
	style="height:{height}px;--sidebar-inset:0px"
>
	<div class="flex h-12 shrink-0 items-center border-b px-4 text-sm font-medium">
		Cave layouts hill climb
	</div>
	<div class="min-h-0 flex-1 overflow-hidden">
		<div class="mx-auto flex w-full max-w-3xl flex-col gap-3 px-4 pt-6 text-sm">
			<p class="text-muted-foreground">
				Round 5 is in. The reviewer scored the cave layouts 7.6 again, with the same notes about
				guaranteed beats and the dark fork and rift shots.
			</p>
		</div>
	</div>
	<div class="relative mx-auto w-full max-w-3xl px-4 pb-4">
		<CodingPendingRequest
			conversationId="chat-1"
			{request}
			onrespond={agent ? async () => true : undefined}
		/>
		{#if queued.length > 0}
			<QueuedMessages
				items={queued}
				busy
				onsendnow={() => {}}
				onedit={() => {}}
				onremove={() => {}}
				onresume={() => {}}
			/>
		{/if}
		<PromptInput class="launch-composer" value="" onValueChange={() => {}} onSubmit={() => {}}>
			<PromptInputTextarea placeholder="Type your answer…" />
			<PromptInputActions class="justify-between">
				<div class="flex items-center gap-1">
					<Button variant="ghost" size="icon" aria-label="Attach files">
						<PaperclipIcon class="size-4" />
					</Button>
					<Button variant="ghost" size="icon" aria-label="Dictate">
						<MicIcon class="size-4" />
					</Button>
				</div>
				<Button size="sm" variant="destructive" aria-label="Stop">
					<SquareIcon class="size-4" />
				</Button>
			</PromptInputActions>
		</PromptInput>
	</div>
</div>
