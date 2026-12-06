<script lang="ts">
	import type { OpenUIComponentProps } from '../../context.js';
	import SvgNode from './svg-node.svelte';
	import { STANDALONE_VIEW_BOX, setSvgScale, viewBoxSize } from './svg.js';

	/**
	 * A shape or group outside an Svg (straight in a Col, say): drawn in its own
	 * small drawing on the 0-100 grid shapes usually use.
	 */
	let { node }: OpenUIComponentProps = $props();

	const WIDTH = 160;
	setSvgScale({ unitsPerPx: viewBoxSize(STANDALONE_VIEW_BOX).width / WIDTH });
</script>

<svg
	data-openui-svg
	class="block h-auto max-w-full overflow-hidden text-foreground"
	viewBox={STANDALONE_VIEW_BOX}
	width={WIDTH}
	aria-hidden="true"
	focusable="false"
>
	<SvgNode value={node} />
</svg>
