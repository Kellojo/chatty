<script lang="ts">
	import type { OpenUIComponentProps } from '../context.js';
	import { TONE_PILL, str, tone } from './values.js';

	let { props }: OpenUIComponentProps<{ text?: unknown; tone?: unknown }> = $props();
</script>

<span
	class="inline-flex h-5 w-fit shrink-0 items-center rounded-3xl px-2 text-xs font-medium whitespace-nowrap {TONE_PILL[
		tone(props.tone)
	]}">{str(props.text) ?? ''}</span
>
