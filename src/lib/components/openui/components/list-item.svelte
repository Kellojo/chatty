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
		<span class="text-sm leading-6 font-medium text-foreground">{str(props.title) ?? ''}</span>
		{#if description}
			<span class="text-xs leading-5 text-muted-foreground">{description}</span>
		{/if}
	</div>
	{#if trailing}
		<span class="shrink-0 text-sm leading-6 text-muted-foreground tabular-nums">{trailing}</span>
	{/if}
</div>
