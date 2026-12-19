<script lang="ts">
	import type { Component } from 'svelte';
	import XIcon from '@lucide/svelte/icons/x';
	import StickyNoteIcon from '@lucide/svelte/icons/sticky-note';
	import TypeIcon from '@lucide/svelte/icons/type';
	import ImageIcon from '@lucide/svelte/icons/image';
	import CodeXmlIcon from '@lucide/svelte/icons/code-xml';
	import FrameIcon from '@lucide/svelte/icons/frame';
	import MoveUpRightIcon from '@lucide/svelte/icons/move-up-right';
	import type { BoardItemType } from '$lib/boards/items.js';
	import type { CanvasChip } from './canvas-session.svelte.js';

	/** The selected board items, as context chips in the composer (PLAN.md §3.1). */
	let { chips, onremove }: { chips: CanvasChip[]; onremove: (id: string) => void } = $props();

	const MAX_SHOWN = 4;
	const ICONS: Record<BoardItemType, Component<{ class?: string }>> = {
		note: StickyNoteIcon,
		text: TypeIcon,
		image: ImageIcon,
		html: CodeXmlIcon,
		frame: FrameIcon,
		arrow: MoveUpRightIcon
	};

	const shown = $derived(chips.slice(0, MAX_SHOWN));
	const more = $derived(chips.length - shown.length);
</script>

{#if chips.length > 0}
	<ul
		class="flex flex-wrap gap-1.5 px-3 pt-2"
		aria-label={chips.length === 1
			? '1 selected item as context'
			: `${chips.length} selected items as context`}
	>
		{#each shown as chip (chip.id)}
			{@const Icon = ICONS[chip.type]}
			<li
				class="flex max-w-56 items-center gap-1 rounded-md bg-muted py-0.5 pr-0.5 pl-2 text-xs font-medium"
				title={chip.label}
			>
				<Icon class="size-3 shrink-0 text-muted-foreground" />
				<span class="truncate">{chip.label}</span>
				<button
					type="button"
					class="rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
					aria-label="Remove {chip.label} from the context"
					onclick={() => onremove(chip.id)}
				>
					<XIcon class="size-3" />
				</button>
			</li>
		{/each}
		{#if more > 0}
			<li class="flex items-center rounded-md bg-muted px-2 py-0.5 text-xs text-muted-foreground">
				+{more} more
			</li>
		{/if}
	</ul>
{/if}
