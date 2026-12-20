<script lang="ts">
	import type { OpenUIComponentProps } from '../../context.js';
	import { str } from '../values.js';

	let { props }: OpenUIComponentProps<{ text?: unknown }> = $props();
</script>

<!-- A field or group label: a small muted eyebrow, so it never reads as a level-3 Title. -->
<p
	class="text-xs leading-5 font-semibold tracking-wide wrap-break-word text-muted-foreground uppercase"
>
	{str(props.text) ?? ''}
</p>
