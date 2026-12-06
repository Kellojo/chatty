<script lang="ts">
	import type { OpenUIComponentProps } from '../context.js';
	import { str } from './values.js';

	let { props }: OpenUIComponentProps<{ text?: unknown }> = $props();
</script>

<p class="text-xs wrap-break-word text-muted-foreground">{str(props.text) ?? ''}</p>
