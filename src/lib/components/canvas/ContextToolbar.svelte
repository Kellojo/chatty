<script lang="ts">
	// Floats above a single selected item: note colours, Interact and versions for HTML pages,
	// the full item menu, delete.
	import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
	import EllipsisIcon from '@lucide/svelte/icons/ellipsis';
	import PointerIcon from '@lucide/svelte/icons/pointer';
	import Trash2Icon from '@lucide/svelte/icons/trash-2';
	import * as DropdownMenu from '$lib/components/ui/dropdown-menu/index.js';
	import { NOTE_COLORS, type BoardItem } from '$lib/boards/items.js';
	import type { Viewport } from './viewport.svelte.js';

	let {
		item,
		viewport,
		interacting,
		oncolor,
		oninteract,
		onversion,
		onmenu,
		ondelete
	}: {
		item: BoardItem;
		viewport: Viewport;
		interacting: boolean;
		oncolor: (color: string) => void;
		oninteract: (on: boolean) => void;
		onversion: (n: number) => void;
		/** Opens the item's menu below the button. */
		onmenu: (button: HTMLElement) => void;
		ondelete: () => void;
	} = $props();

	/** Room kept clear for ChatView's top bar. */
	const TOP_CLEAR = 64;
	let height = $state(40);

	const pos = $derived.by(() => {
		const gap = item.type === 'frame' ? 40 : 12;
		const top = viewport.toScreen(item.x + item.w / 2, item.y);
		const bottom = viewport.toScreen(item.x, item.y + item.h);
		const extra = interacting ? 30 : 0;
		let y = top.y - gap - extra - height;
		// No room above: show it below the item instead.
		if (y < TOP_CLEAR) y = Math.max(TOP_CLEAR, bottom.y + 12);
		const x = Math.min(Math.max(top.x, 140), viewport.width - 140);
		return { x, y };
	});

	const color = $derived(String(item.props.color ?? 'yellow'));
	const n = $derived(item.html?.n ?? 1);
	const count = $derived(item.html?.count ?? 1);
	const btn =
		'inline-flex h-[30px] items-center gap-1.5 rounded-lg px-2 text-[12.5px] font-medium text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:h-10';
</script>

<div
	bind:clientHeight={height}
	class="absolute z-[14] flex -translate-x-1/2 items-center gap-0.5 rounded-[10px] border border-border bg-popover p-[3px] whitespace-nowrap shadow-[0_1px_2px_oklch(0_0_0/6%),0_4px_16px_oklch(0_0_0/8%)]"
	style:left="{pos.x}px"
	style:top="{pos.y}px"
	role="toolbar"
	aria-label="Item actions"
	data-canvas-ignore
>
	{#if item.type === 'note'}
		{#each NOTE_COLORS as c (c)}
			<button
				type="button"
				class="mx-0.5 size-[18px] rounded-full border border-black/15 outline-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:ring-2 aria-pressed:ring-info aria-pressed:ring-offset-1 aria-pressed:ring-offset-popover pointer-coarse:size-7"
				style:background="var(--note-{c})"
				aria-label="{c} note"
				aria-pressed={color === c}
				onclick={() => oncolor(c)}
			></button>
		{/each}
		<div class="mx-0.5 h-5 w-px bg-border"></div>
	{/if}
	{#if item.type === 'html'}
		<button
			type="button"
			class="{btn} {interacting ? 'bg-info text-white hover:bg-info/90 hover:text-white' : ''}"
			aria-pressed={interacting}
			onclick={() => oninteract(!interacting)}
		>
			<PointerIcon class="size-3.5" />
			{interacting ? 'Interacting · Esc' : 'Interact'}
		</button>
		{#if count > 1}
			<DropdownMenu.Root>
				<DropdownMenu.Trigger class={btn} aria-label="Version {n} of {count}">
					v{n} of {count}
					<ChevronDownIcon class="size-3.5" />
				</DropdownMenu.Trigger>
				<DropdownMenu.Content align="start" class="min-w-40">
					<DropdownMenu.Label>Versions</DropdownMenu.Label>
					<DropdownMenu.RadioGroup
						value={String(n)}
						onValueChange={(v) => {
							const next = Number(v);
							if (next && next !== n) onversion(next);
						}}
					>
						{#each Array.from({ length: count }, (_, i) => count - i) as v (v)}
							<DropdownMenu.RadioItem value={String(v)}>
								Version {v}{v === count ? ' (latest)' : ''}
							</DropdownMenu.RadioItem>
						{/each}
					</DropdownMenu.RadioGroup>
				</DropdownMenu.Content>
			</DropdownMenu.Root>
		{/if}
		<div class="mx-0.5 h-5 w-px bg-border"></div>
	{/if}
	<button
		type="button"
		class={btn}
		aria-label="More actions"
		aria-haspopup="menu"
		onclick={(e) => onmenu(e.currentTarget)}
	>
		<EllipsisIcon class="size-3.5" />
	</button>
	<button type="button" class={btn} aria-label="Delete" onclick={ondelete}>
		<Trash2Icon class="size-3.5" />
	</button>
</div>
