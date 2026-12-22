<script lang="ts">
	import KeyRoundIcon from '@lucide/svelte/icons/key-round';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import { Button } from '$lib/components/ui/button/index.js';
	import type { ApiKey } from '$lib/types.js';
	import type { ApiScope } from './scopes.js';

	/** The keys that can do a task, or a prompt to create one. Step 1 of every guide. */
	let {
		scope,
		keys,
		onCreateKey,
		onEditKey
	}: {
		scope: ApiScope;
		keys: ApiKey[];
		onCreateKey: (scope: ApiScope) => void;
		onEditKey: (key: ApiKey) => void;
	} = $props();

	const matching = $derived(keys.filter((k) => k.scopes.includes(scope)));
</script>

<div
	class="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl px-3 py-2.5 {matching.length
		? 'bg-muted/50'
		: 'border border-dashed border-border'}"
>
	<KeyRoundIcon class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
	<!-- Phones: the text takes the row and the button goes under it. -->
	<p class="min-w-0 flex-1 text-sm text-muted-foreground max-sm:basis-[calc(100%-2rem)]">
		{#if matching.length === 0}
			Needs a key with the <code class="rounded bg-muted px-1 py-0.5 text-xs">{scope}</code> scope. You
			have none yet.
		{:else}
			Works with
			<!-- Each name keeps its comma when the list wraps. -->
			{#each matching as key, i (key.id)}<span class="mr-1 inline-block"
					><button
						type="button"
						class="rounded-sm text-left font-medium text-foreground underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
						title="Edit {key.label}"
						onclick={() => onEditKey(key)}>{key.label}</button
					>{i < matching.length - 1 ? ',' : ''}</span
				>{/each}
		{/if}
	</p>
	<Button
		size="sm"
		variant={matching.length ? 'ghost' : 'outline'}
		onclick={() => onCreateKey(scope)}
	>
		<PlusIcon class="size-4" />{matching.length ? 'New key' : 'Create key'}
	</Button>
</div>
