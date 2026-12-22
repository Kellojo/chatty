<script lang="ts">
	// The phone drawer's Usage tile: how much of the tightest subscription is used. Desktop
	// shows every limit in the rail instead (RailLimits).
	import type { PlanLimits } from './plan-limits.svelte.js';
	import { planTiles } from './rail-limits.js';

	let { limits }: { limits: PlanLimits } = $props();

	const tightest = $derived(planTiles(limits.accounts, limits.now)[0]);
</script>

{#if tightest}
	<!-- Just a percentage after the tile's "Usage" label, so it's the share used ("Usage 7%"),
	     not left: anything wider spills past the drawer onto the page. -->
	<span
		class="text-[11px] whitespace-nowrap tabular-nums {tightest.level === 'critical'
			? 'text-destructive'
			: tightest.level === 'warning'
				? 'text-amber-600 dark:text-amber-400'
				: 'text-muted-foreground'}"
	>
		{100 - tightest.left}%<span class="sr-only"> of {tightest.name} plan used</span>
	</span>
{/if}
