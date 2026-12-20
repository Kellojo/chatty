<script lang="ts">
	import type { Component, Snippet } from 'svelte';

	let {
		icon: Icon,
		title,
		description,
		compact = false,
		children
	}: {
		icon: Component<{ class?: string }>;
		title: string;
		description?: string;
		/** One short row from sm up (icon, text, actions), for an empty section above other content. */
		compact?: boolean;
		/** Call to action under the text. */
		children?: Snippet;
	} = $props();
</script>

<div
	class="flex flex-col items-center gap-3 px-6 text-center {compact
		? 'py-4 sm:flex-row sm:gap-3 sm:text-left'
		: 'py-10'}"
>
	<div
		class="flex shrink-0 items-center justify-center rounded-xl bg-muted text-muted-foreground {compact
			? 'size-8 rounded-lg'
			: 'size-10'}"
	>
		<Icon class={compact ? 'size-4' : 'size-5'} />
	</div>
	<div class="flex min-w-0 flex-col gap-1 {compact ? 'sm:flex-1' : ''}">
		<p class="text-sm font-medium">{title}</p>
		{#if description}
			<p class="max-w-sm text-sm text-pretty text-muted-foreground">{description}</p>
		{/if}
	</div>
	{#if children}
		<div
			class="flex flex-wrap justify-center gap-2 max-sm:w-full max-sm:max-w-xs max-sm:flex-col max-sm:items-stretch {compact
				? 'sm:shrink-0'
				: ''}"
		>
			{@render children()}
		</div>
	{/if}
</div>
