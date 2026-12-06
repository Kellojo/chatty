<script lang="ts">
	import type { OpenUIComponentProps } from '../context.js';
	import { TONE_TEXT, str, tone } from './values.js';

	let { props }: OpenUIComponentProps<{ text?: unknown; tone?: unknown }> = $props();
</script>

<!-- Body copy: the chat's size on its own, the card's smaller body size inside one; normal leading in a Box tile. -->
<p
	data-openui-text
	class="leading-7 wrap-break-word whitespace-pre-line in-data-openui-box:leading-6 in-data-openui-card:text-sm in-data-openui-card:leading-6 {TONE_TEXT[
		tone(props.tone)
	]}"
>
	{str(props.text) ?? ''}
</p>
