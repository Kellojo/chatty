<script lang="ts">
	import type { BoardItem } from '$lib/boards/items.js';
	import EditableText from './EditableText.svelte';

	let {
		item,
		editing,
		oncommit
	}: {
		item: BoardItem;
		editing: boolean;
		oncommit: (props: Record<string, unknown>, h?: number) => void;
	} = $props();

	const color = $derived(typeof item.props.color === 'string' ? item.props.color : 'yellow');
	const text = $derived(typeof item.props.text === 'string' ? item.props.text : '');
</script>

<div
	class="size-full overflow-hidden rounded-[4px_4px_14px_4px] px-3.5 pt-3.5 pb-6 text-[14.5px] leading-[1.4] shadow-[0_1px_1px_oklch(0_0_0/6%),0_6px_14px_-6px_oklch(0_0_0/22%)]"
	style:background="var(--note-{color})"
	style:color="var(--note-{color}-fg)"
>
	<EditableText
		{text}
		{editing}
		placeholder={editing ? '' : 'Empty note'}
		class="min-h-[1.4em] break-words whitespace-pre-wrap"
		oncommit={(value, el) => {
			// Grow the note to fit its text (never shrink what the user sized).
			const needed = Math.ceil(el.scrollHeight + 14 + 24);
			const h = needed > item.h ? needed : undefined;
			if (value !== text || h) oncommit({ text: value }, h);
		}}
	/>
</div>
