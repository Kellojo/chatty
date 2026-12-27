<script lang="ts">
	// Screenshot harness: the real start page inside the app shell's <main>
	// (see src/routes/(app)/+layout.svelte), without the sidebar.
	import StartPage from '../../../../routes/(app)/+page.svelte';

	let { data }: { data: Record<string, unknown> } = $props();
</script>

<div data-shot-shell class="flex h-screen w-full overflow-hidden bg-background text-foreground">
	<main class="relative flex h-full w-full min-w-0 flex-col pt-(--safe-top) md:flex-1">
		<!-- eslint-disable-next-line @typescript-eslint/no-explicit-any -->
		<StartPage data={data as any} />
	</main>
</div>
