<script lang="ts">
	import RenderNode from '../render-node.svelte';
	import type { OpenUIComponentProps } from '../context.js';
	import { groupFiles } from './file-runs.js';
	import { GAP, str } from './values.js';

	let { props }: OpenUIComponentProps<{ children?: unknown; gap?: unknown }> = $props();

	const gap = $derived(str(props.gap) ?? 'md');
</script>

<!-- Lines of body copy in a row read as one passage: their own leading already spaces them,
     so a Text right after a Text sits closer than the gap between other blocks. -->
<div
	class={[
		'flex min-w-0 flex-col',
		GAP[gap] ?? GAP.md,
		gap === 'sm'
			? '[&>[data-openui-text]+[data-openui-text]]:-mt-1'
			: '[&>[data-openui-text]+[data-openui-text]]:-mt-2'
	]}
>
	<RenderNode value={groupFiles(props.children)} />
</div>
