<script lang="ts">
	// Sizes as labelled bars, each relative to the largest one.
	import { formatBytes } from '$lib/formats.js';

	let {
		entries
	}: {
		entries: { label: string; bytes: number | null; note?: string }[];
	} = $props();

	const largest = $derived(Math.max(1, ...entries.map((e) => e.bytes ?? 0)));
</script>

<ul class="flex flex-col gap-3">
	{#each entries as entry (entry.label)}
		<li class="flex flex-col gap-1.5">
			<div class="flex items-baseline justify-between gap-4 text-sm">
				<span class="min-w-0 truncate">{entry.label}</span>
				<span class="shrink-0 tabular-nums">
					{#if entry.note}<span class="mr-2 text-xs text-muted-foreground">{entry.note}</span
						>{/if}{entry.bytes === null ? 'Not readable' : formatBytes(entry.bytes)}
				</span>
			</div>
			<div class="h-1.5 rounded-full bg-muted" aria-hidden="true">
				{#if entry.bytes}
					<div
						class="h-full min-w-1 rounded-full bg-chart-1"
						style:width="{(entry.bytes / largest) * 100}%"
					></div>
				{/if}
			</div>
		</li>
	{/each}
</ul>
