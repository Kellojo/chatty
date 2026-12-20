<script lang="ts">
	import type { OpenUIComponentProps } from '../context.js';
	import { str } from './values.js';

	let {
		props
	}: OpenUIComponentProps<{ title?: unknown; description?: unknown; trailing?: unknown }> =
		$props();

	const description = $derived(str(props.description));
	const trailing = $derived(str(props.trailing));
</script>

<!-- The trailing value sits on the title's baseline. -->
<div class="flex min-w-0 items-baseline justify-between gap-3">
	<div class="flex min-w-0 flex-col">
		<span class="text-sm leading-6 font-medium wrap-break-word text-foreground"
			>{str(props.title) ?? ''}</span
		>
		{#if description}
			<span class="text-xs leading-5 wrap-break-word text-muted-foreground">{description}</span>
		{/if}
	</div>
	{#if trailing}
		<span
			class="max-w-1/2 shrink-0 text-right text-sm leading-6 wrap-break-word text-muted-foreground tabular-nums"
			>{trailing}</span
		>
	{/if}
</div>
