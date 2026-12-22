<script lang="ts">
	import { Button } from '$lib/components/ui/button/index.js';
	import CornerDownRightIcon from '@lucide/svelte/icons/corner-down-right';
	import PaperclipIcon from '@lucide/svelte/icons/paperclip';
	import PencilIcon from '@lucide/svelte/icons/pencil';
	import PlayIcon from '@lucide/svelte/icons/play';
	import SendHorizontalIcon from '@lucide/svelte/icons/send-horizontal';
	import Trash2Icon from '@lucide/svelte/icons/trash-2';
	import type { QueuedMessage } from '$lib/state/message-queue.svelte.js';

	let {
		items,
		paused = false,
		busy = false,
		disabled = false,
		attached = true,
		floating = false,
		onsendnow,
		onedit,
		onremove,
		onresume
	}: {
		items: QueuedMessage[];
		/** The queue waits for the user instead of sending when the reply ends. */
		paused?: boolean;
		/** A reply is still running, so "send now" interrupts it. */
		busy?: boolean;
		/** A message is being sent right now; actions would race it. */
		disabled?: boolean;
		/** The composer follows directly: tuck in behind its top edge. Otherwise a card of its own. */
		attached?: boolean;
		/** Over the canvas board rather than the chat page: lift off it with a shadow. */
		floating?: boolean;
		onsendnow: (item: QueuedMessage) => void;
		onedit: (item: QueuedMessage) => void;
		onremove: (item: QueuedMessage) => void;
		onresume: () => void;
	} = $props();

	function preview(item: QueuedMessage): string {
		const text = item.text.replace(/\s+/g, ' ').trim();
		if (text) return text;
		return item.files.length === 1 ? item.files[0].filename : `${item.files.length} files`;
	}

	// Rows light up on hover, so their buttons need a tint that shows on top of that.
	const action =
		'text-foreground/80 hover:bg-foreground/10 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring dark:hover:bg-foreground/10';
	// One waiting message has room to spell its action out; in a list the label would only repeat.
	const labelled = $derived(items.length === 1 && !paused);
	// More rows than fit: the cap cuts through a row and fades it, so the list reads as scrollable.
	const scrolls = $derived(items.length > 4);
	const iconAction = `${action} size-7 @max-md:size-8 pointer-coarse:size-10`;
</script>

<!-- Opaque, as the canvas board can be right behind it. Attached, it runs on under the composer's
     rounded corners (1.5rem); it must stay unpositioned to be painted below the composer. -->
<section
	class={[
		'border bg-popover text-popover-foreground',
		attached ? 'mx-3 -mb-6 rounded-t-2xl pb-6' : 'mb-1 rounded-2xl',
		floating && 'shadow-lg dark:shadow-black/60'
	]}
	aria-label="Queued messages"
>
	<!-- Detached, the padding makes up for the inset, so the text keeps its place. -->
	<div class={['@container py-2', attached ? 'px-2' : 'px-5']}>
		<div class="flex items-center justify-between gap-2 px-1.5 pb-1">
			<p class="text-xs text-foreground/70" role="status">
				<span class="font-medium text-foreground">{items.length} queued</span>
				<span aria-hidden="true">·</span>
				{#if paused}
					<span class="font-medium text-amber-700 dark:text-amber-400">Paused</span>
					<span aria-hidden="true">·</span> Nothing sends until you resume
				{:else if busy}
					Sends when the reply finishes
				{:else}
					Sending…
				{/if}
			</p>
			{#if paused}
				<Button
					variant="secondary"
					size="xs"
					class="-mr-1.5 h-7 bg-foreground/10 hover:bg-foreground/15 focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:h-10"
					{disabled}
					onclick={onresume}
				>
					<PlayIcon />
					Resume queue
				</Button>
			{/if}
		</div>
		<!-- A long queue scrolls instead of covering the chat or the board. -->
		<ul
			class={[
				'flex flex-col',
				scrolls &&
					'max-h-42 overflow-y-auto overscroll-contain mask-b-from-[calc(100%-1rem)] pb-4 @max-md:max-h-45 pointer-coarse:max-h-54'
			]}
		>
			{#each items as item (item.id)}
				<li
					class="group flex items-center gap-2 rounded-lg px-1.5 py-1 focus-within:bg-muted hover:bg-muted"
					data-queued-message
				>
					{#if item.text.trim()}
						<CornerDownRightIcon class="size-3.5 shrink-0 text-muted-foreground" />
					{:else}
						<!-- Only files: the row shows their name, which must not read as typed text. -->
						<PaperclipIcon class="size-3.5 shrink-0 text-muted-foreground" />
					{/if}
					<span
						class={[
							'line-clamp-1 min-w-0 flex-1 text-sm wrap-anywhere @max-md:line-clamp-2',
							!item.text.trim() && 'text-foreground/80'
						]}
						title={item.text || undefined}
						data-queued-text
					>
						{preview(item)}
					</span>
					{#if item.files.length > 0 && item.text.trim()}
						<span
							class="mr-1 flex shrink-0 items-center gap-0.5 text-xs text-foreground/70"
							title="{item.files.length} attached"
						>
							<PaperclipIcon class="size-3" />
							<span aria-hidden="true">{item.files.length}</span>
							<span class="sr-only">{item.files.length} attached</span>
						</span>
					{/if}
					<div class="flex shrink-0 items-center gap-1">
						<Button
							variant="ghost"
							size="xs"
							class={labelled
								? [
										action,
										'h-7 text-foreground/90 @max-md:size-8 pointer-coarse:h-10 pointer-coarse:@max-md:w-10'
									]
								: [iconAction, 'px-0']}
							{disabled}
							title={busy ? 'Send now (stops the current reply)' : 'Send now'}
							onclick={() => onsendnow(item)}
						>
							<SendHorizontalIcon />
							<!-- Icon-only where narrow (phones, the canvas drawer), so the message keeps the room. -->
							<span class={labelled ? '@max-md:sr-only' : 'sr-only'}>Send now</span>
						</Button>
						<Button
							variant="ghost"
							size="icon-xs"
							class={iconAction}
							{disabled}
							aria-label="Edit queued message"
							title="Edit"
							onclick={() => onedit(item)}
						>
							<PencilIcon />
						</Button>
						<Button
							variant="ghost"
							size="icon-xs"
							class={[
								iconAction,
								'ml-2',
								'hover:bg-destructive/10 hover:text-destructive dark:hover:bg-destructive/20'
							]}
							aria-label="Remove queued message"
							title="Remove"
							onclick={() => onremove(item)}
						>
							<Trash2Icon />
						</Button>
					</div>
				</li>
			{/each}
		</ul>
	</div>
</section>
