<script lang="ts">
	import AgentRunStatus from '$lib/components/app/AgentRunStatus.svelte';
	import AnimatedNumber, { type NumberFormatKind } from '$lib/components/app/AnimatedNumber.svelte';
	import AnimatedElapsed from '$lib/components/app/AnimatedElapsed.svelte';
	import { isStoppedRun } from '$lib/agent-labels.js';
	import { RUN_KINDS, runKind, type RunKind } from '$lib/agent-display.js';
	import {
		matchesFilter,
		runStatusWord,
		summarizeRuns,
		type RunFilter
	} from '$lib/agent-run-summary.js';
	import { formatDateTime, formatTimeAgo, timeAgoParts } from '$lib/datetime.js';
	import { cn } from '$lib/utils.js';
	import type { TimeFormat } from '$lib/user-settings.js';
	import type { AgentRun } from '$lib/types.js';

	/** The page loads at most this many runs. */
	const SLOTS = 50;

	let {
		runs,
		timeFormat,
		hrefOf,
		filter,
		onfilter
	}: {
		runs: AgentRun[];
		timeFormat: TimeFormat;
		/** Where a run opens; null when its transcript is gone. */
		hrefOf: (run: AgentRun) => string | null;
		/** The list's filter: runs it hides are dimmed in the strip. */
		filter: RunFilter;
		/** Sets the runs list's filter (the Failed stat toggles failures). */
		onfilter: (filter: RunFilter) => void;
	} = $props();

	const summary = $derived(summarizeRuns(runs));
	// The newest run that's done: a running one is already the list's first row.
	const last = $derived(
		runs.find((run) => run.status !== 'running' && run.status !== 'awaiting_input')
	);
	const lastAgo = $derived(last ? timeAgoParts(last.startedAt) : null);
	// Only recent failures turn the count red; an old one isn't news.
	const recentFailure = $derived(runs.slice(0, 5).some((run) => matchesFilter(run, 'failed')));
	// Oldest first, so the strip reads left to right like a timeline.
	const timeline = $derived([...runs].reverse().slice(-SLOTS));
	// The legend names only the kinds that appear in the strip.
	const legend = $derived(
		(Object.keys(RUN_KINDS) as RunKind[]).filter((kind) =>
			timeline.some((run) => runKind(run) === kind)
		)
	);
</script>

{#snippet stat(
	label: string,
	value: number | string | null,
	hint?: string,
	format?: NumberFormatKind
)}
	<div class="flex min-w-0 flex-col gap-0.5">
		<dt class="text-xs text-muted-foreground">{label}</dt>
		<dd class="truncate text-lg leading-7 font-semibold tabular-nums">
			<AnimatedNumber {value} {format} />
		</dd>
		{#if hint}<dd class="truncate text-xs text-muted-foreground">{hint}</dd>{/if}
	</div>
{/snippet}

<section
	class="flex flex-col gap-4 rounded-2xl border border-border/70 bg-card p-4 text-card-foreground shadow-xs sm:p-5"
	aria-label="Run summary"
>
	{#if timeline.length > 0}
		<div class="flex flex-col gap-2.5">
			<div class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
				<h2 class="text-sm font-medium">
					Last {runs.length} runs
					<span class="font-normal text-muted-foreground">
						· since {formatTimeAgo(timeline[0].startedAt)}</span
					>
				</h2>
				<ul class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
					{#each legend as kind (kind)}
						<li class="flex items-center gap-1.5">
							<span
								class={cn(
									'size-2 rounded-[2px]',
									RUN_KINDS[kind].class.replace(/\banimate-pulse\b/, '')
								)}
								aria-hidden="true"
							></span>{RUN_KINDS[kind].label}
						</li>
					{/each}
				</ul>
			</div>
			<p class="sr-only">
				{summary.succeeded} succeeded, {summary.counts.failed} failed, {summary.active} active.
			</p>
			<!-- Pointer shortcut only; the list below has the same links for keyboards. Oldest on the left. -->
			<div class="flex flex-wrap gap-1" aria-hidden="true">
				{#each timeline as run (run.id)}
					{@const href = hrefOf(run)}
					{@const title = `${runStatusWord(run)} · ${formatDateTime(run.startedAt, timeFormat)}`}
					{@const tone = cn(
						'size-3.5 rounded-[4px] transition-opacity sm:size-4',
						RUN_KINDS[runKind(run)].class,
						!matchesFilter(run, filter) && 'opacity-25'
					)}
					{#if href}
						<!-- eslint-disable svelte/no-navigation-without-resolve -- resolved in runHref -->
						<a
							{href}
							tabindex="-1"
							{title}
							class="{tone} hover:ring-2 hover:ring-ring/60 hover:ring-offset-1 hover:ring-offset-card"
						></a>
						<!-- eslint-enable svelte/no-navigation-without-resolve -->
					{:else}
						<span {title} class={tone}></span>
					{/if}
				{/each}
			</div>
		</div>
	{/if}

	<dl class="grid grid-cols-2 gap-x-6 gap-y-4 border-t border-border/60 pt-4 md:grid-cols-4">
		{@render stat(
			'Success rate',
			summary.successRate === null ? null : Math.round(summary.successRate * 100) / 100,
			summary.finished > 0
				? `${summary.succeeded} of ${summary.finished} finished`
				: 'No finished runs yet',
			'percent'
		)}
		<div class="flex min-w-0 flex-col gap-0.5">
			<dt class="text-xs text-muted-foreground">Typical run</dt>
			<dd class="truncate text-lg leading-7 font-semibold tabular-nums">
				{#if summary.medianMs === null}—{:else}<AnimatedElapsed ms={summary.medianMs} />{/if}
			</dd>
			<dd class="truncate text-xs text-muted-foreground">
				{summary.medianMs === null ? 'No finished runs yet' : `Median of ${summary.finished}`}
			</dd>
		</div>
		<div class="flex min-w-0 flex-col gap-0.5">
			<dt class="text-xs text-muted-foreground">Failed</dt>
			<dd
				class={cn(
					'truncate text-lg leading-7 font-semibold tabular-nums',
					recentFailure && 'text-red-600 dark:text-red-400'
				)}
			>
				<AnimatedNumber value={summary.counts.failed} />
			</dd>
			<dd class="truncate text-xs text-muted-foreground">
				{#if summary.counts.failed > 0}
					{@const showing = filter === 'failed'}
					<button
						type="button"
						class="rounded-sm text-foreground underline decoration-muted-foreground/40 underline-offset-2 hover:decoration-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
						onclick={() => onfilter(showing ? 'all' : 'failed')}
					>
						{showing ? 'Show all runs' : 'Show failed runs'}
					</button>
				{:else}
					None in the last {runs.length}
				{/if}
			</dd>
		</div>
		<div class="flex min-w-0 flex-col gap-0.5">
			<dt class="text-xs text-muted-foreground">Last finished</dt>
			<dd
				class="truncate text-lg leading-7 font-semibold"
				title={last ? formatDateTime(last.startedAt, timeFormat) : undefined}
			>
				{#if !lastAgo}—{:else if 'text' in lastAgo}{lastAgo.text}{:else}<AnimatedNumber
						value={lastAgo.value}
						suffix="{lastAgo.unit} ago"
					/>{/if}
			</dd>
			{#if !last}
				<dd class="truncate text-xs text-muted-foreground">Still running</dd>
			{:else}
				<dd><AgentRunStatus status={last.status} stopped={isStoppedRun(last)} label /></dd>
			{/if}
		</div>
	</dl>
</section>
