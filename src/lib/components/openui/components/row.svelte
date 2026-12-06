<script lang="ts">
	import RenderNode from '../render-node.svelte';
	import type { OpenUIComponentProps } from '../context.js';
	import { GAP, str } from './values.js';

	let { props }: OpenUIComponentProps<{ children?: unknown; gap?: unknown; align?: unknown }> =
		$props();

	const JUSTIFY: Record<string, string> = {
		start: 'justify-start',
		center: 'justify-center',
		end: 'justify-end',
		between: 'justify-between'
	};
</script>

<div
	class="flex min-w-0 flex-wrap items-center *:data-openui-stat:flex-[1_1_8rem] {GAP[
		str(props.gap) ?? 'md'
	] ?? GAP.md} {JUSTIFY[str(props.align) ?? 'start'] ?? ''}"
>
	<RenderNode value={props.children} />
</div>
