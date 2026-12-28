<script lang="ts" module>
	import type { Alignment } from './canvas-geometry.js';

	/** What the menu can do; the editor carries it out on the items the menu is open for. */
	export type BoardMenuAction =
		| { kind: 'add'; type: 'note' | 'text' | 'frame' }
		| { kind: 'align'; to: Alignment }
		| { kind: 'order'; to: 'front' | 'back' }
		| {
				kind:
					| 'edit'
					| 'openTab'
					| 'downloadHtml'
					| 'cut'
					| 'copy'
					| 'paste'
					| 'duplicate'
					| 'frame'
					| 'exportImage'
					| 'copyImage'
					| 'selectAll'
					| 'zoomFit'
					| 'zoomSelection'
					| 'delete';
		  };

	/** Where the menu was opened, and for which items (none: the board itself). */
	export interface BoardMenuTarget {
		anchor: { getBoundingClientRect: () => DOMRect };
		/** The board point clicked: new and pasted items go here. */
		at: { x: number; y: number };
		ids: string[];
	}
</script>

<script lang="ts">
	// The board's right-click menu, also opened by an item's "⋯" button. View only boards keep
	// the entries that change nothing.
	import AlignIcon from '@lucide/svelte/icons/align-start-vertical';
	import BringToFrontIcon from '@lucide/svelte/icons/bring-to-front';
	import ClipboardPasteIcon from '@lucide/svelte/icons/clipboard-paste';
	import CodeIcon from '@lucide/svelte/icons/code';
	import CopyIcon from '@lucide/svelte/icons/copy';
	import CopyPlusIcon from '@lucide/svelte/icons/copy-plus';
	import ExternalLinkIcon from '@lucide/svelte/icons/external-link';
	import FrameIcon from '@lucide/svelte/icons/frame';
	import ImageDownIcon from '@lucide/svelte/icons/image-down';
	import ImagesIcon from '@lucide/svelte/icons/images';
	import PencilIcon from '@lucide/svelte/icons/pencil';
	import PointerIcon from '@lucide/svelte/icons/pointer';
	import ScanIcon from '@lucide/svelte/icons/scan';
	import ScissorsIcon from '@lucide/svelte/icons/scissors';
	import SendToBackIcon from '@lucide/svelte/icons/send-to-back';
	import SquareDashedMousePointerIcon from '@lucide/svelte/icons/square-dashed-mouse-pointer';
	import StickyNoteIcon from '@lucide/svelte/icons/sticky-note';
	import Trash2Icon from '@lucide/svelte/icons/trash-2';
	import TypeIcon from '@lucide/svelte/icons/type';
	import * as DropdownMenu from '$lib/components/ui/dropdown-menu/index.js';
	import type { BoardItem } from '$lib/boards/items.js';
	import { canCopyImages } from './export-image.js';
	import { MOD } from './keyboard.js';

	let {
		open = $bindable(),
		anchor,
		items,
		boardEmpty,
		readOnly,
		onaction
	}: {
		open: boolean;
		anchor: BoardMenuTarget['anchor'] | null;
		/** The items the menu is for. */
		items: BoardItem[];
		boardEmpty: boolean;
		readOnly: boolean;
		onaction: (action: BoardMenuAction) => void;
	} = $props();

	const single = $derived(items.length === 1 ? items[0] : null);
	const alignable = $derived(items.filter((i) => i.type !== 'arrow').length);
	const hasFrame = $derived(items.some((i) => i.type === 'frame'));

	const ALIGNMENTS: Array<{ to: Alignment; label: string; min: number }> = [
		{ to: 'left', label: 'Left edges', min: 2 },
		{ to: 'centerX', label: 'Centres, horizontally', min: 2 },
		{ to: 'right', label: 'Right edges', min: 2 },
		{ to: 'top', label: 'Top edges', min: 2 },
		{ to: 'centerY', label: 'Centres, vertically', min: 2 },
		{ to: 'bottom', label: 'Bottom edges', min: 2 },
		{ to: 'spaceX', label: 'Even gaps across', min: 3 },
		{ to: 'spaceY', label: 'Even gaps down', min: 3 }
	];

	/** Starts text editing or moves focus: waits until the closing menu lets go of the focus. */
	let afterClose: BoardMenuAction | null = null;
	const later = (action: BoardMenuAction) => (afterClose = action);
	function onCloseAutoFocus(e: Event) {
		e.preventDefault();
		const action = afterClose;
		afterClose = null;
		if (action) onaction(action);
	}
</script>

{#snippet imageEntries(label: string)}
	<DropdownMenu.Item disabled={boardEmpty} onSelect={() => onaction({ kind: 'exportImage' })}>
		<ImageDownIcon />{label}
	</DropdownMenu.Item>
	{#if canCopyImages()}
		<DropdownMenu.Item disabled={boardEmpty} onSelect={() => onaction({ kind: 'copyImage' })}>
			<ImagesIcon />Copy as image
		</DropdownMenu.Item>
	{/if}
{/snippet}

<!-- Without the scroll lock the board stays live, so a right-click elsewhere moves the menu. -->
<DropdownMenu.Root bind:open>
	<DropdownMenu.Content
		class="w-60"
		customAnchor={anchor}
		preventScroll={false}
		aria-label={items.length ? 'Item menu' : 'Board menu'}
		{onCloseAutoFocus}
	>
		{#if items.length}
			{#if single && !readOnly && (single.type === 'note' || single.type === 'text' || single.type === 'frame')}
				<DropdownMenu.Item onSelect={() => later({ kind: 'edit' })}>
					<PencilIcon />{single.type === 'frame' ? 'Rename' : 'Edit text'}
					<DropdownMenu.Shortcut>↵</DropdownMenu.Shortcut>
				</DropdownMenu.Item>
			{:else if single?.type === 'html' && !readOnly}
				<DropdownMenu.Item onSelect={() => later({ kind: 'edit' })}>
					<PointerIcon />Interact
					<DropdownMenu.Shortcut>↵</DropdownMenu.Shortcut>
				</DropdownMenu.Item>
			{/if}
			{#if single?.type === 'html' || single?.type === 'image'}
				<DropdownMenu.Item onSelect={() => onaction({ kind: 'openTab' })}>
					<ExternalLinkIcon />Open in new tab
				</DropdownMenu.Item>
			{/if}
			{#if !readOnly}
				{#if single && single.type !== 'arrow'}
					<DropdownMenu.Separator />
				{/if}
				<DropdownMenu.Item onSelect={() => onaction({ kind: 'cut' })}>
					<ScissorsIcon />Cut
					<DropdownMenu.Shortcut>{MOD}X</DropdownMenu.Shortcut>
				</DropdownMenu.Item>
				<DropdownMenu.Item onSelect={() => onaction({ kind: 'copy' })}>
					<CopyIcon />Copy
					<DropdownMenu.Shortcut>{MOD}C</DropdownMenu.Shortcut>
				</DropdownMenu.Item>
				<DropdownMenu.Item onSelect={() => onaction({ kind: 'duplicate' })}>
					<CopyPlusIcon />Duplicate
					<DropdownMenu.Shortcut>{MOD}D</DropdownMenu.Shortcut>
				</DropdownMenu.Item>
			{/if}
			<DropdownMenu.Separator />
			{@render imageEntries(single?.type === 'image' ? 'Download image' : 'Export as image')}
			{#if single?.type === 'html'}
				<DropdownMenu.Item onSelect={() => onaction({ kind: 'downloadHtml' })}>
					<CodeIcon />Download HTML
				</DropdownMenu.Item>
			{/if}
			<DropdownMenu.Separator />
			<DropdownMenu.Item onSelect={() => onaction({ kind: 'zoomSelection' })}>
				<ScanIcon />{items.length > 1 ? 'Zoom to selection' : 'Zoom to item'}
				{#if !readOnly}<DropdownMenu.Shortcut>⇧2</DropdownMenu.Shortcut>{/if}
			</DropdownMenu.Item>
			{#if !readOnly}
				{#if alignable > 1}
					<DropdownMenu.Sub>
						<DropdownMenu.SubTrigger><AlignIcon />Align</DropdownMenu.SubTrigger>
						<DropdownMenu.SubContent>
							{#each ALIGNMENTS as a (a.to)}
								{#if a.to === 'top' || a.to === 'spaceX'}<DropdownMenu.Separator />{/if}
								<DropdownMenu.Item
									disabled={alignable < a.min}
									onSelect={() => onaction({ kind: 'align', to: a.to })}
								>
									{a.label}
								</DropdownMenu.Item>
							{/each}
						</DropdownMenu.SubContent>
					</DropdownMenu.Sub>
				{/if}
				{#if !hasFrame}
					<DropdownMenu.Item onSelect={() => later({ kind: 'frame' })}>
						<FrameIcon />Put in a frame
					</DropdownMenu.Item>
				{/if}
				<DropdownMenu.Item onSelect={() => onaction({ kind: 'order', to: 'front' })}>
					<BringToFrontIcon />Bring to front
					<DropdownMenu.Shortcut>]</DropdownMenu.Shortcut>
				</DropdownMenu.Item>
				<DropdownMenu.Item onSelect={() => onaction({ kind: 'order', to: 'back' })}>
					<SendToBackIcon />Send to back
					<DropdownMenu.Shortcut>[</DropdownMenu.Shortcut>
				</DropdownMenu.Item>
				<DropdownMenu.Separator />
				<DropdownMenu.Item variant="destructive" onSelect={() => onaction({ kind: 'delete' })}>
					<Trash2Icon />Delete
					<DropdownMenu.Shortcut>Del</DropdownMenu.Shortcut>
				</DropdownMenu.Item>
			{/if}
		{:else}
			{#if !readOnly}
				<DropdownMenu.Item onSelect={() => later({ kind: 'add', type: 'note' })}>
					<StickyNoteIcon />Add note
				</DropdownMenu.Item>
				<DropdownMenu.Item onSelect={() => later({ kind: 'add', type: 'text' })}>
					<TypeIcon />Add text
				</DropdownMenu.Item>
				<DropdownMenu.Item onSelect={() => later({ kind: 'add', type: 'frame' })}>
					<FrameIcon />Add frame
				</DropdownMenu.Item>
				<DropdownMenu.Separator />
				<DropdownMenu.Item onSelect={() => onaction({ kind: 'paste' })}>
					<ClipboardPasteIcon />Paste here
					<DropdownMenu.Shortcut>{MOD}V</DropdownMenu.Shortcut>
				</DropdownMenu.Item>
				<DropdownMenu.Item disabled={boardEmpty} onSelect={() => onaction({ kind: 'selectAll' })}>
					<SquareDashedMousePointerIcon />Select all
					<DropdownMenu.Shortcut>{MOD}A</DropdownMenu.Shortcut>
				</DropdownMenu.Item>
				<DropdownMenu.Separator />
			{/if}
			{@render imageEntries('Export board as image')}
			<DropdownMenu.Separator />
			<DropdownMenu.Item onSelect={() => onaction({ kind: 'zoomFit' })}>
				<ScanIcon />Zoom to fit
				{#if !readOnly}<DropdownMenu.Shortcut>⇧1</DropdownMenu.Shortcut>{/if}
			</DropdownMenu.Item>
		{/if}
	</DropdownMenu.Content>
</DropdownMenu.Root>
