<script lang="ts">
	import type { Snippet } from 'svelte';

	/** A form control with its label above, and optionally its value at the right. */
	let { label, value, children }: { label?: string; value?: string; children: Snippet<[string]> } =
		$props();

	const id = $props.id();
</script>

<div class="flex min-w-0 flex-col gap-1.5">
	{#if label || value}
		<div class="flex items-baseline justify-between gap-3 text-sm">
			{#if label}<label for={id} class="font-medium text-foreground">{label}</label>{/if}
			{#if value}<span class="text-muted-foreground tabular-nums">{value}</span>{/if}
		</div>
	{/if}
	{@render children(id)}
</div>
