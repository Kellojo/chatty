<script lang="ts">
	import type { OpenUIComponentProps } from '../context.js';
	import { TONE_PILL, str, tone } from './values.js';

	let { props }: OpenUIComponentProps<{ text?: unknown; tone?: unknown }> = $props();
</script>

<span
	class="inline-flex min-h-5 w-fit max-w-full shrink-0 items-center rounded-[0.625rem] px-2 py-0.5 text-xs leading-4 font-medium wrap-break-word {TONE_PILL[
		tone(props.tone)
	]}">{str(props.text) ?? ''}</span
>
