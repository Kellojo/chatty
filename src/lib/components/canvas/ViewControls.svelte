<script lang="ts">
	// The top-right island: undo/redo, zoom level (with a menu: zoom, image export) and zoom to fit.
	// View only boards keep just the zoom controls.
	import ImageDownIcon from '@lucide/svelte/icons/image-down';
	import Redo2Icon from '@lucide/svelte/icons/redo-2';
	import ScanIcon from '@lucide/svelte/icons/scan';
	import Undo2Icon from '@lucide/svelte/icons/undo-2';
	import * as DropdownMenu from '$lib/components/ui/dropdown-menu/index.js';
	import * as Tooltip from '$lib/components/ui/tooltip/index.js';
	import { MOD as mod } from './keyboard.js';

	let {
		zoom,
		readOnly,
		canUndo,
		canRedo,
		onundo,
		onredo,
		onzoom,
		onfit,
		onexport
	}: {
		zoom: number;
		readOnly: boolean;
		canUndo: boolean;
		canRedo: boolean;
		onundo: () => void;
		onredo: () => void;
		onzoom: (z: number) => void;
		onfit: () => void;
		/** Null: nothing on the board to export. */
		onexport: (() => void) | null;
	} = $props();

	const btn =
		'inline-flex size-[34px] items-center justify-center rounded-lg text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40 pointer-coarse:size-10';
</script>

{#snippet tip(label: string, shortcut: string)}
	<Tooltip.Content side="bottom">
		{label}<span class="opacity-60">{shortcut}</span>
	</Tooltip.Content>
{/snippet}

<div
	class="absolute top-[72px] right-3 z-[15] flex h-11 items-center gap-0.5 rounded-xl border border-border bg-popover p-1 shadow-[0_1px_2px_oklch(0_0_0/6%),0_4px_16px_oklch(0_0_0/8%)]"
	role="toolbar"
	aria-label="View"
	data-canvas-ignore
>
	{#if !readOnly}
		<Tooltip.Root>
			<Tooltip.Trigger class={btn} aria-label="Undo ({mod}Z)" disabled={!canUndo} onclick={onundo}>
				<Undo2Icon class="size-4" />
			</Tooltip.Trigger>
			{@render tip('Undo', `${mod}Z`)}
		</Tooltip.Root>
		<Tooltip.Root>
			<Tooltip.Trigger
				class={btn}
				aria-label="Redo ({mod}Shift+Z)"
				disabled={!canRedo}
				onclick={onredo}
			>
				<Redo2Icon class="size-4" />
			</Tooltip.Trigger>
			{@render tip('Redo', `${mod}⇧Z`)}
		</Tooltip.Root>
		<div class="mx-0.5 h-5 w-px bg-border"></div>
	{/if}
	<DropdownMenu.Root>
		<DropdownMenu.Trigger
			class="inline-flex h-[34px] min-w-[52px] items-center justify-center rounded-lg px-1.5 text-[12.5px] text-muted-foreground tabular-nums outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring aria-expanded:bg-accent"
			aria-label="Zoom {Math.round(zoom * 100)}%. View options"
		>
			{Math.round(zoom * 100)}%
		</DropdownMenu.Trigger>
		<DropdownMenu.Content align="end" class="min-w-44">
			<DropdownMenu.Item onSelect={onfit}>
				Zoom to fit
				<DropdownMenu.Shortcut>⇧1</DropdownMenu.Shortcut>
			</DropdownMenu.Item>
			<DropdownMenu.Item onSelect={() => onzoom(zoom * 1.25)}>
				Zoom in
				<DropdownMenu.Shortcut>{mod}+</DropdownMenu.Shortcut>
			</DropdownMenu.Item>
			<DropdownMenu.Item onSelect={() => onzoom(zoom / 1.25)}>
				Zoom out
				<DropdownMenu.Shortcut>{mod}-</DropdownMenu.Shortcut>
			</DropdownMenu.Item>
			<DropdownMenu.Separator />
			{#each [0.5, 1, 2] as z (z)}
				<DropdownMenu.Item onSelect={() => onzoom(z)}>
					{z * 100}%
					{#if z === 1}<DropdownMenu.Shortcut>{mod}0</DropdownMenu.Shortcut>{/if}
				</DropdownMenu.Item>
			{/each}
			<DropdownMenu.Separator />
			<DropdownMenu.Item disabled={!onexport} onSelect={() => onexport?.()}>
				<ImageDownIcon />
				Export as image
			</DropdownMenu.Item>
		</DropdownMenu.Content>
	</DropdownMenu.Root>
	<Tooltip.Root>
		<Tooltip.Trigger class={btn} aria-label="Zoom to fit (Shift+1)" onclick={onfit}>
			<ScanIcon class="size-4" />
		</Tooltip.Trigger>
		{@render tip('Zoom to fit', '⇧1')}
	</Tooltip.Root>
</div>
