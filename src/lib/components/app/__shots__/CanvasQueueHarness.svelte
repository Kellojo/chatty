<script lang="ts">
	// Screenshot harness (canvas-queue-shots.svelte.spec.ts): the composer stack floating over a
	// busy canvas board, laid out like ChatView's, with the real reply card, queue and composer.
	import {
		PromptInput,
		PromptInputTextarea,
		PromptInputActions
	} from '$lib/components/ai/prompt-input/index.js';
	import { Button } from '$lib/components/ui/button/index.js';
	import CanvasReplyCard from '$lib/components/canvas/CanvasReplyCard.svelte';
	import QueuedMessages from '$lib/components/app/QueuedMessages.svelte';
	import type { QueuedMessage } from '$lib/types.js';
	import MicIcon from '@lucide/svelte/icons/mic';
	import PaperclipIcon from '@lucide/svelte/icons/paperclip';
	import SquareIcon from '@lucide/svelte/icons/square';

	let {
		queued,
		paused = false,
		attached = true,
		drawer = false,
		height = 800
	}: {
		queued: QueuedMessage[];
		paused?: boolean;
		attached?: boolean;
		/** The chat drawer is open: the stack sits at its foot. */
		drawer?: boolean;
		height?: number;
	} = $props();

	const noop = () => {};
	const streaming = $derived(!paused);
</script>

<div
	class="relative overflow-hidden bg-background text-foreground"
	style="height:{height}px;--sidebar-inset:0px"
>
	<!-- Stand-in board: strong colours, lines and text, the worst case behind the stack. -->
	<div
		class="absolute inset-0"
		style="background:linear-gradient(90deg,#7c3f58 0 22%,#e0955a 22% 45%,#46566e 45% 64%,#d8b27a 64%)"
	>
		<svg class="absolute inset-0 size-full" aria-hidden="true">
			<path
				d="M0 {height - 190} L420 {height - 130} L700 {height - 240} L1280 {height - 150}"
				fill="none"
				stroke="#facc15"
				stroke-width="6"
				stroke-dasharray="16 8"
			/>
		</svg>
		<p class="absolute inset-x-6 bottom-6 text-lg leading-8 font-semibold text-white">
			{'You start here. Another run, another tower. Each boss is a part of it. Past pieces that fell off the climb. '.repeat(
				8
			)}
		</p>
	</div>

	{#if drawer}
		<div class="absolute inset-y-0 right-0 z-30 w-[380px] border-l bg-background shadow-xl"></div>
	{/if}
	<div
		class="absolute inset-x-0 bottom-0 pb-4 {drawer
			? 'z-40 px-3 sm:left-auto sm:w-[380px]'
			: 'z-30 mx-auto w-full max-w-3xl px-4'}"
	>
		{#if !drawer}
			<CanvasReplyCard
				text={streaming ? '' : 'The tower now leans over the first biome.'}
				activity="Read · …/world/a.png"
				{streaming}
				onshowchanges={noop}
				onopenchat={noop}
				ondismiss={noop}
				onunfold={noop}
			/>
		{/if}
		<QueuedMessages
			items={queued}
			{paused}
			{attached}
			busy={streaming}
			floating={!drawer}
			onsendnow={noop}
			onedit={noop}
			onremove={noop}
			onresume={noop}
		/>
		{#if !attached}
			<div
				class="mb-2 flex items-center rounded-2xl border bg-popover py-1 pr-1 pl-3 text-sm text-foreground/80"
			>
				<span class="flex-1">Editing message</span>
				<Button variant="ghost" size="sm" class="h-7">Cancel</Button>
			</div>
		{/if}
		<PromptInput
			class={drawer ? '' : 'shadow-lg dark:shadow-black/60'}
			value=""
			onValueChange={noop}
			onSubmit={noop}
		>
			<PromptInputTextarea
				placeholder={streaming ? 'Queue a follow-up message…' : 'Ask anything…'}
			/>
			<PromptInputActions class="justify-between">
				<div class="flex items-center gap-1">
					<Button variant="ghost" size="icon" aria-label="Attach files">
						<PaperclipIcon class="size-4" />
					</Button>
					<Button variant="ghost" size="icon" aria-label="Dictate">
						<MicIcon class="size-4" />
					</Button>
				</div>
				{#if streaming}
					<Button size="sm" variant="destructive" aria-label="Stop">
						<SquareIcon class="size-4" />
					</Button>
				{/if}
			</PromptInputActions>
		</PromptInput>
	</div>
</div>
