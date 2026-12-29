<script lang="ts">
	import type { Component, Snippet } from 'svelte';
	import FileXIcon from '@lucide/svelte/icons/file-x';

	/** The file viewer's message in place of a file it can't show (yet), with what to do instead. */
	let {
		title,
		detail,
		icon: Icon = FileXIcon,
		error = false,
		actions
	}: {
		title: string;
		detail: string;
		icon?: Component<{ class?: string }>;
		error?: boolean;
		actions?: Snippet;
	} = $props();
</script>

<div
	class="flex min-h-48 flex-col items-center justify-center gap-1.5 p-6 text-center text-sm"
	role={error ? 'alert' : undefined}
>
	<Icon class={['mb-1 size-6', error ? 'text-destructive' : 'text-muted-foreground'].join(' ')} />
	<p class="font-medium text-foreground">{title}</p>
	<p class="max-w-md text-muted-foreground">{detail}</p>
	{#if actions}
		<div class="mt-2 flex flex-wrap justify-center gap-2">{@render actions()}</div>
	{/if}
</div>
