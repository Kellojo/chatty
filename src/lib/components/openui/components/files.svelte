<script lang="ts">
	import RenderNode from '../render-node.svelte';
	import type { OpenUIComponentProps } from '../context.js';

	/** Files that follow each other (see `groupFiles`): side by side, as many as fit on a line. */
	let { props }: OpenUIComponentProps<{ children: unknown[] }> = $props();

	const several = $derived(props.children.length > 1);
</script>

<!-- Never wide enough for more than a tile (see file-widget.svelte): three to a line, on a phone
     too, also inside a Card. A File on its own keeps its row. -->
<div
	data-openui-files={several ? 'several' : 'one'}
	class={['min-w-0', several && '@container/files']}
>
	<div
		class={several
			? 'grid grid-cols-[repeat(auto-fit,minmax(6rem,1fr))] gap-2 @md/files:grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] @md/files:gap-3'
			: 'contents'}
	>
		<RenderNode value={props.children} />
	</div>
</div>
