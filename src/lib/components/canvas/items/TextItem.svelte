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

	const SIZES: Record<string, string> = {
		s: 'text-base font-medium',
		m: 'text-xl font-semibold',
		l: 'text-[28px] font-bold tracking-[-0.02em]',
		xl: 'text-[40px] font-bold tracking-[-0.025em]'
	};
	const text = $derived(typeof item.props.text === 'string' ? item.props.text : '');
	const size = $derived(SIZES[String(item.props.size)] ?? SIZES.l);
</script>

<div class="size-full leading-tight text-foreground">
	<EditableText
		{text}
		{editing}
		placeholder="Text"
		class="{size} break-words whitespace-pre-wrap"
		oncommit={(value, el) => {
			const needed = Math.ceil(el.scrollHeight);
			const h = needed > item.h ? needed : undefined;
			if (value !== text || h) oncommit({ text: value }, h);
		}}
	/>
</div>
