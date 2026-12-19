<script lang="ts">
	// The left tool island (a horizontal strip above the composer on phones).
	import type { Component } from 'svelte';
	import AppWindowIcon from '@lucide/svelte/icons/app-window';
	import FrameIcon from '@lucide/svelte/icons/frame';
	import HandIcon from '@lucide/svelte/icons/hand';
	import ImageIcon from '@lucide/svelte/icons/image';
	import MousePointer2Icon from '@lucide/svelte/icons/mouse-pointer-2';
	import MoveUpRightIcon from '@lucide/svelte/icons/move-up-right';
	import StickyNoteIcon from '@lucide/svelte/icons/sticky-note';
	import TypeIcon from '@lucide/svelte/icons/type';
	import * as Tooltip from '$lib/components/ui/tooltip/index.js';
	import type { Tool } from './keyboard.js';

	let {
		tool,
		onselect,
		onimage,
		phoneBottom = 140
	}: {
		tool: Tool;
		onselect: (tool: Tool) => void;
		/** The image button opens the file picker right away. */
		onimage: () => void;
		/** Phones: px from the bottom, so the strip sits above the composer and reply card. */
		phoneBottom?: number;
	} = $props();

	interface ToolDef {
		id: Tool;
		label: string;
		key?: string;
		icon: Component<{ class?: string }>;
	}
	const groups: ToolDef[][] = [
		[
			{ id: 'select', label: 'Select', key: 'V', icon: MousePointer2Icon },
			{ id: 'hand', label: 'Hand', key: 'H', icon: HandIcon }
		],
		[
			{ id: 'note', label: 'Sticky note', key: 'N', icon: StickyNoteIcon },
			{ id: 'text', label: 'Text', key: 'T', icon: TypeIcon },
			{ id: 'frame', label: 'Frame', key: 'F', icon: FrameIcon },
			{ id: 'arrow', label: 'Arrow', key: 'A', icon: MoveUpRightIcon }
		],
		[
			{ id: 'image', label: 'Image', icon: ImageIcon },
			{ id: 'html', label: 'HTML page', icon: AppWindowIcon }
		]
	];
</script>

<div
	class="absolute top-1/2 left-3 z-[15] flex -translate-y-1/2 flex-col gap-0.5 rounded-xl border border-border bg-popover p-1 shadow-[0_1px_2px_oklch(0_0_0/6%),0_4px_16px_oklch(0_0_0/8%)] max-sm:top-auto max-sm:bottom-(--phone-bottom) max-sm:left-1/2 max-sm:max-w-[calc(100%-1.5rem)] max-sm:-translate-x-1/2 max-sm:translate-y-0 max-sm:flex-row max-sm:overflow-x-auto"
	style:--phone-bottom="{phoneBottom}px"
	role="toolbar"
	aria-label="Board tools"
	aria-orientation="vertical"
	data-canvas-ignore
>
	{#each groups as group, gi (gi)}
		{#if gi > 0}
			<div
				class="mx-auto my-0.5 h-px w-5 bg-border max-sm:mx-0.5 max-sm:my-auto max-sm:h-5 max-sm:w-px"
			></div>
		{/if}
		{#each group as t (t.id)}
			<Tooltip.Root>
				<Tooltip.Trigger
					class="relative inline-flex size-[34px] shrink-0 items-center justify-center rounded-lg text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-accent aria-pressed:text-foreground pointer-coarse:size-10"
					aria-label={t.key ? `${t.label} (${t.key})` : t.label}
					aria-pressed={tool === t.id}
					onclick={() => (t.id === 'image' ? onimage() : onselect(t.id))}
				>
					<t.icon class="size-4" />
					{#if t.key}
						<kbd
							class="pointer-events-none absolute right-[3px] bottom-px font-sans text-[8.5px] font-medium opacity-60"
							>{t.key}</kbd
						>
					{/if}
				</Tooltip.Trigger>
				<Tooltip.Content side="right">
					{t.label}{#if t.key}<span class="opacity-60">{t.key}</span>{/if}
				</Tooltip.Content>
			</Tooltip.Root>
		{/each}
	{/each}
</div>
