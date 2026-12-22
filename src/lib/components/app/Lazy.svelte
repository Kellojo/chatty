<script lang="ts" generics="C">
	import type { Snippet } from 'svelte';

	/**
	 * Loads a component the first time it's needed, for dialogs and panels most
	 * visits never open. Once loaded it stays mounted, so it keeps its state and
	 * close animation. A failed load (offline) is tried again the next time.
	 *
	 *   <Lazy when={open} load={() => import('./BigDialog.svelte')}>
	 *     {#snippet children(BigDialog)}<BigDialog bind:open />{/snippet}
	 *   </Lazy>
	 */
	let {
		when,
		load,
		children
	}: {
		when: boolean;
		load: () => Promise<{ default: C }>;
		children: Snippet<[C]>;
	} = $props();

	let component = $state.raw<C | null>(null);
	let loading = false;

	$effect(() => {
		if (!when || component || loading) return;
		loading = true;
		load()
			.then((module) => (component = module.default))
			.catch((e) => console.error('Failed to load a part of the app:', e))
			.finally(() => (loading = false));
	});
</script>

{#if component}
	{@render children(component)}
{/if}
