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
		oncommit: (props: Record<string, unknown>) => void;
	} = $props();

	const title = $derived(typeof item.props.title === 'string' ? item.props.title : 'Frame');
</script>

<div class="size-full rounded-[14px] border border-border bg-card/50">
	<!-- The title sits above the frame (board space reserved by FRAME_LABEL_SPACE). -->
	<div
		class="absolute -top-7 left-0.5 flex max-w-full items-center gap-1.5 text-[13px] font-semibold whitespace-nowrap text-muted-foreground"
		data-frame-title
	>
		<EditableText
			text={title}
			{editing}
			multiline={false}
			placeholder="Frame"
			class="min-w-8 truncate"
			oncommit={(value) => {
				if (value !== title) oncommit({ title: value || 'Frame' });
			}}
		/>
	</div>
</div>
