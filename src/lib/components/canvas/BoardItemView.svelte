<script lang="ts">
	// One board item in board space: position, stacking, focus, the AI badge and the pop-in/flash
	// effects around the type's own view.
	import type { ImageWidth } from '$lib/boards/image-widths.js';
	import { itemLabel, type BoardItem } from '$lib/boards/items.js';
	import AiBadge from './items/AiBadge.svelte';
	import ArrowItem from './items/ArrowItem.svelte';
	import FrameItem from './items/FrameItem.svelte';
	import HtmlItem from './items/HtmlItem.svelte';
	import ImageItem from './items/ImageItem.svelte';
	import NoteItem from './items/NoteItem.svelte';
	import TextItem from './items/TextItem.svelte';

	let {
		item,
		rank,
		boardId,
		conversationId,
		tabbable,
		readOnly,
		editing,
		interacting,
		live,
		picture,
		imageWidth,
		fresh,
		flash,
		oncommit,
		onversion,
		onfocusitem,
		onhover
	}: {
		item: BoardItem;
		/** Stacking order (frames lowest). */
		rank: number;
		boardId: string;
		conversationId: string;
		/** The one item in the Tab sequence (the canvas moves focus between items itself). */
		tabbable: boolean;
		/** View only: no control on the item may change the board. */
		readOnly: boolean;
		editing: boolean;
		interacting: boolean;
		live: boolean;
		/** HTML items: show a picture of the page, this large, while it isn't live. */
		picture: 'small' | 'large' | null;
		/** Image items: show copies at most this wide. */
		imageWidth?: ImageWidth;
		fresh: boolean;
		flash: boolean;
		oncommit: (id: string, props: Record<string, unknown>, h?: number) => void;
		onversion: (id: string, n: number) => void;
		onfocusitem: (id: string, el: HTMLElement) => void;
		onhover: (id: string | null) => void;
	} = $props();

	const TYPE_NAMES: Record<string, string> = {
		note: 'Note',
		text: 'Text',
		frame: 'Frame',
		image: 'Image',
		html: 'HTML page',
		arrow: 'Arrow'
	};
	const label = $derived(`${TYPE_NAMES[item.type] ?? item.type}: ${itemLabel(item)}`);
	const commit = (props: Record<string, unknown>, h?: number) => oncommit(item.id, props, h);
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<div
	class="canvas-item absolute outline-none focus-visible:outline-2 focus-visible:outline-offset-[6px] focus-visible:outline-ring {item.type ===
	'arrow'
		? 'pointer-events-none'
		: ''} {fresh ? 'canvas-pop' : ''} {flash ? 'canvas-flash' : ''}"
	style:left="{item.x}px"
	style:top="{item.y}px"
	style:width="{item.w}px"
	style:height="{item.h}px"
	style:z-index={rank}
	style:rotate={item.rotation ? `${item.rotation}deg` : undefined}
	data-item-id={item.id}
	data-item-type={item.type}
	tabindex={tabbable ? 0 : -1}
	role="group"
	aria-roledescription="board item"
	aria-label={label}
	onfocus={(e) => onfocusitem(item.id, e.currentTarget)}
	onpointerenter={() => item.type === 'html' && onhover(item.id)}
	onpointerleave={() => item.type === 'html' && onhover(null)}
>
	{#if item.type === 'note'}
		<NoteItem {item} {editing} oncommit={commit} />
	{:else if item.type === 'text'}
		<TextItem {item} {editing} oncommit={commit} />
	{:else if item.type === 'frame'}
		<FrameItem {item} {editing} oncommit={commit} />
	{:else if item.type === 'image'}
		<ImageItem {item} {conversationId} width={imageWidth} />
	{:else if item.type === 'html'}
		<HtmlItem
			{item}
			{boardId}
			{live}
			{picture}
			{readOnly}
			{interacting}
			onversion={(n) => onversion(item.id, n)}
		/>
	{:else if item.type === 'arrow'}
		<ArrowItem {item} />
	{/if}
	{#if item.aiTurnId && item.type !== 'html' && item.type !== 'arrow'}
		<div
			class="pointer-events-none absolute -top-2.5 -right-2.5 rounded-md bg-background shadow-sm"
		>
			<AiBadge />
		</div>
	{/if}
</div>

<style>
	.canvas-pop {
		animation: canvas-pop 0.35s cubic-bezier(0.2, 0.9, 0.3, 1.2);
	}
	@keyframes canvas-pop {
		from {
			opacity: 0;
			transform: scale(0.94);
		}
	}
	.canvas-flash::before {
		content: '';
		position: absolute;
		inset: -8px;
		border-radius: 14px;
		box-shadow: 0 0 0 3px color-mix(in oklch, var(--info) 60%, transparent);
		animation: canvas-flash 1.4s ease-out forwards;
		pointer-events: none;
	}
	@keyframes canvas-flash {
		to {
			box-shadow: 0 0 0 14px transparent;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.canvas-pop {
			animation: none;
		}
		.canvas-flash::before {
			animation: none;
			opacity: 0.8;
		}
	}
</style>
