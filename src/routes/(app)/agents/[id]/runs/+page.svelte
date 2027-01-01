<script lang="ts">
	import { tick } from 'svelte';
	import { invalidateAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import BellIcon from '@lucide/svelte/icons/bell';
	import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
	import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
	import HistoryIcon from '@lucide/svelte/icons/history';
	import MessageCircleIcon from '@lucide/svelte/icons/message-circle';
	import { toast } from 'svelte-sonner';
	import { Button } from '$lib/components/ui/button/index.js';
	import AgentHeader from '$lib/components/app/AgentHeader.svelte';
	import AgentRunStatus from '$lib/components/app/AgentRunStatus.svelte';
	import AgentRunSummary from '$lib/components/app/AgentRunSummary.svelte';
	import AnimatedElapsed from '$lib/components/app/AnimatedElapsed.svelte';
	import AnimatedNumber from '$lib/components/app/AnimatedNumber.svelte';
	import EmptyState from '$lib/components/app/EmptyState.svelte';
	import { formatRunDuration, formatRunError, isStoppedRun } from '$lib/agent-labels.js';
	import {
		matchesFilter,
		runStatusWord,
		summarizeRuns,
		type RunFilter
	} from '$lib/agent-run-summary.js';
	import { formatDateTime, formatTime, formatTimeAgo } from '$lib/datetime.js';
	import { onServerEvent } from '$lib/state/events.svelte.js';
	import { cn } from '$lib/utils.js';
	import type { AgentRun, AgentRunTrigger } from '$lib/types.js';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	let stopBusy = $state<string | null>(null);
	let filter = $state<RunFilter>('all');
	let historyEl = $state<HTMLElement>();

	/** From the summary's "Show failed runs" / "Show all runs": filter, then bring the list into view. */
	async function showFiltered(next: RunFilter) {
		filter = next;
		await tick();
		const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
		historyEl?.scrollIntoView({ block: 'start', behavior: reduced ? 'auto' : 'smooth' });
		historyEl
			?.querySelector<HTMLElement>(`[data-filter="${next}"]`)
			?.focus({ preventScroll: true });
	}

	const counts = $derived(summarizeRuns(data.runs).counts);
	const visible = $derived(data.runs.filter((run) => matchesFilter(run, filter)));
	const FILTERS: { key: RunFilter; label: string }[] = [
		{ key: 'all', label: 'All' },
		{ key: 'attention', label: 'Active' },
		{ key: 'failed', label: 'Failed' },
		{ key: 'success', label: 'Succeeded' }
	];
	// Ticks while a run is going, so its elapsed time stays current.
	let now = $state(Date.now());
	$effect(() => {
		if (!data.runs.some((run) => run.status === 'running')) return;
		const id = setInterval(() => (now = Date.now()), 1000);
		return () => clearInterval(id);
	});

	/** What started a run, in words. */
	const TRIGGER_WORDS: Record<AgentRunTrigger, string> = {
		manual: 'Run manually',
		schedule: 'On schedule',
		event: 'On an event',
		http: 'Via the HTTP API',
		chat: 'From a chat'
	};

	const FILTER_EMPTY: Record<RunFilter, string> = {
		all: 'No runs',
		attention: 'Nothing running or waiting for you',
		failed: 'No failed runs',
		success: 'No successful runs'
	};

	// Runs of this agent starting, asking or finishing elsewhere refresh the list.
	$effect(() => {
		const agentId = data.agent.id;
		let timer: ReturnType<typeof setTimeout> | null = null;
		const off = onServerEvent((event) => {
			if (
				event.type !== 'agent.run.started' &&
				event.type !== 'agent.run.awaiting_input' &&
				event.type !== 'agent.run.finished'
			) {
				return;
			}
			if (event.agentId !== agentId) return;
			if (timer) return;
			timer = setTimeout(() => {
				timer = null;
				void invalidateAll();
			}, 300);
		});
		return () => {
			off();
			if (timer) clearTimeout(timer);
		};
	});

	/** Stops a running run, or dismisses the question of one waiting for you (same endpoint). */
	async function stopRun(run: AgentRun) {
		const dismiss = run.status === 'awaiting_input';
		stopBusy = run.id;
		try {
			const res = await fetch(`/api/agent-runs/${run.id}/stop`, { method: 'POST' });
			if (!res.ok) {
				const body = (await res.json().catch(() => null)) as { message?: string } | null;
				toast.error(
					body?.message ?? (dismiss ? 'Failed to dismiss question' : 'Failed to stop run')
				);
				return;
			}
			toast.success(dismiss ? 'Question dismissed' : 'Stop requested');
			await invalidateAll();
		} finally {
			stopBusy = null;
		}
	}

	/**
	 * Where a run's transcript lives: its chat (runs that can ask you things), the
	 * run page, or nowhere once its chat was deleted. A run that's still going has
	 * its run page even before a conversation is linked.
	 */
	function transcriptOf(run: AgentRun): 'chat' | 'run' | 'removed' {
		const where = data.transcripts[run.id] ?? 'run';
		return where === 'removed' && run.status === 'running' ? 'run' : where;
	}

	/** The row's link target, or null when the transcript is gone. */
	function runHref(run: AgentRun): string | null {
		const where = transcriptOf(run);
		if (where === 'removed') return null;
		return where === 'chat' && run.conversationId
			? resolve(`chat/${run.conversationId}`)
			: resolve(`agents/${data.agent.id}/runs/${run.id}`);
	}

	/**
	 * Runs are grouped by day for the last week (Today, Yesterday, "Mon, Dec 1"),
	 * then by month. Only rows in a month group carry their date.
	 */
	function groupLabel(timestamp: number): string {
		const day = new Date(timestamp);
		const today = new Date();
		const diff = daysAgo(timestamp);
		if (diff < 7) return dayLabel(timestamp);
		const month = day.toLocaleDateString(undefined, {
			month: 'long',
			...(day.getFullYear() === today.getFullYear() ? {} : { year: 'numeric' })
		});
		const thisMonth =
			day.getFullYear() === today.getFullYear() && day.getMonth() === today.getMonth();
		return thisMonth ? `Earlier in ${month}` : month;
	}

	function daysAgo(timestamp: number): number {
		const startOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
		return Math.round((startOf(new Date()) - startOf(new Date(timestamp))) / 86_400_000);
	}

	function dayLabel(timestamp: number): string {
		const day = new Date(timestamp);
		const today = new Date();
		const diff = daysAgo(timestamp);
		if (diff === 0) return 'Today';
		if (diff === 1) return 'Yesterday';
		return day.toLocaleDateString(undefined, {
			weekday: diff < 7 ? 'long' : 'short',
			month: 'short',
			day: 'numeric',
			...(day.getFullYear() === today.getFullYear() ? {} : { year: 'numeric' })
		});
	}
</script>

{#snippet filters()}
	<div class="flex flex-wrap gap-1" role="group" aria-label="Filter runs">
		{#each FILTERS as f (f.key)}
			{#if f.key === 'all' || counts[f.key] > 0 || filter === f.key}
				<Button
					variant={filter === f.key ? 'secondary' : 'ghost'}
					size="sm"
					class={cn(
						'h-8 gap-1.5 rounded-full px-3 text-xs',
						filter === f.key ? 'ring-1 ring-border ring-inset' : 'text-muted-foreground'
					)}
					aria-pressed={filter === f.key}
					data-filter={f.key}
					onclick={() => (filter = f.key)}
				>
					{f.label}
					<AnimatedNumber class="tabular-nums opacity-70" value={counts[f.key]} />
				</Button>
			{/if}
		{/each}
	</div>
{/snippet}

<svelte:head><title>Runs · {data.agent.name} · Chatty</title></svelte:head>

<div class="flex min-h-0 flex-1 [scrollbar-gutter:stable] flex-col overflow-y-auto">
	<div class="page-column flex flex-col gap-6">
		<AgentHeader agent={data.agent} active="runs" />

		<!-- With only a couple of runs the list says it all. -->
		{#if data.runs.length >= 3}
			<AgentRunSummary
				runs={data.runs}
				timeFormat={data.timeFormat}
				hrefOf={runHref}
				{filter}
				onfilter={showFiltered}
			/>
		{/if}

		<section
			bind:this={historyEl}
			class="flex scroll-mt-4 flex-col gap-3"
			aria-labelledby={data.runs.length > 0 ? 'run-history-heading' : undefined}
		>
			{#if data.runs.length === 0}
				<div class="rounded-2xl border border-dashed border-border">
					<EmptyState
						icon={HistoryIcon}
						title="No runs yet"
						description="Each time this agent runs, on its trigger or when you start it, the run shows up here with its transcript."
					/>
				</div>
			{:else}
				<div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-1">
					<h2 id="run-history-heading" class="text-base font-semibold">History</h2>
					{@render filters()}
				</div>
				{#if visible.length === 0}
					<p
						class="rounded-2xl border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground"
					>
						{FILTER_EMPTY[filter]} in the last {data.runs.length} runs.
						<Button variant="link" class="h-auto p-0" onclick={() => (filter = 'all')}>
							Show all runs
						</Button>
					</p>
				{:else}
					<ul
						class="overflow-clip rounded-2xl border border-border/70 bg-card text-card-foreground shadow-xs"
						aria-label="Runs"
					>
						{#each visible as run, i (run.id)}
							{@const took = formatRunDuration(run)}
							{@const day = dayLabel(run.startedAt)}
							{@const group = groupLabel(run.startedAt)}
							{@const dated = daysAgo(run.startedAt) >= 7}
							{#if i === 0 || group !== groupLabel(visible[i - 1].startedAt)}
								<li
									class={cn(
										'sticky top-0 z-20 bg-card/95 px-4 pt-3 pb-1.5 text-xs font-medium text-muted-foreground backdrop-blur-sm',
										i > 0 && 'border-t border-border/60'
									)}
									role="presentation"
								>
									<h3>{group}</h3>
								</li>
							{/if}
							{@const error = formatRunError(run.error)}
							{@const stopped = isStoppedRun(run)}
							{@const transcript = transcriptOf(run)}
							{@const when = `${formatDateTime(run.startedAt, data.timeFormat)} · ${formatTimeAgo(run.startedAt)}`}
							{@const href = runHref(run)}
							{@const label = `run of ${day}, ${formatTime(run.startedAt, data.timeFormat)}`}
							{@const waiting = run.status === 'awaiting_input'}
							<li
								class={cn(
									'relative flex flex-wrap items-start gap-x-3 gap-y-2 px-4 py-3',
									waiting && 'bg-amber-400/[0.07] dark:bg-amber-300/[0.05]',
									href &&
										'hover:bg-accent/50 has-[a.row-link:focus-visible]:bg-accent/50 has-[a.row-link:focus-visible]:ring-2 has-[a.row-link:focus-visible]:ring-ring has-[a.row-link:focus-visible]:ring-inset'
								)}
							>
								<AgentRunStatus status={run.status} {stopped} class="mt-0.5" />
								<div class="flex min-w-0 flex-1 flex-col gap-0.5">
									<p class="flex min-w-0 flex-wrap items-baseline gap-x-2 text-sm">
										{#if !href}
											<span class="font-medium tabular-nums" title={when}>
												<span class={dated ? 'font-normal text-muted-foreground' : 'sr-only'}
													>{`${day} · `}</span
												>{formatTime(run.startedAt, data.timeFormat)}
											</span>
										{:else}
											<!-- eslint-disable svelte/no-navigation-without-resolve -- resolved in runHref -->
											<a
												{href}
												aria-describedby="run-{run.id}-details"
												class="row-link font-medium tabular-nums outline-none after:absolute after:inset-0 after:content-['']"
												title={when}
											>
												<!-- eslint-enable svelte/no-navigation-without-resolve -->
												<span class={dated ? 'font-normal text-muted-foreground' : 'sr-only'}
													>{`${day} · `}</span
												>{formatTime(run.startedAt, data.timeFormat)}<span class="sr-only"
													>, {runStatusWord(run)}</span
												>
											</a>
										{/if}
										<span class="min-w-0 truncate text-muted-foreground">
											{TRIGGER_WORDS[run.trigger] ??
												run.trigger}{#if data.showUser}{` · by ${data.users[run.userId] ?? run.userId}`}{/if}
										</span>
									</p>
									<div id="run-{run.id}-details" class="flex min-w-0 flex-col gap-0.5 text-xs">
										{#if run.status === 'running'}
											<p class="font-medium text-sky-700 tabular-nums dark:text-sky-300">
												Running for <AnimatedElapsed ms={now - run.startedAt} />
											</p>
										{:else if waiting}
											<p
												class="flex items-center gap-1 font-medium text-amber-800 dark:text-amber-200"
											>
												<CircleAlertIcon class="size-3.5" aria-hidden="true" />Needs your reply
											</p>
										{:else if run.status === 'dismissed' && !error}
											<p class="text-muted-foreground">Question dismissed without a reply</p>
										{/if}
										{#if run.alert?.kind === 'alert' && run.alert.text}
											{@const { title, message } = run.alert.text}
											<p class="flex min-w-0 items-start gap-1 text-foreground">
												<BellIcon class="mt-0.5 size-3 shrink-0" aria-hidden="true" />
												<span class="line-clamp-2"
													><span class="sr-only">Alerted you: </span>{[title, message]
														.filter(Boolean)
														.join(': ')}</span
												>
											</p>
										{:else if run.alert?.kind === 'nothing-new'}
											<p class="text-muted-foreground">Nothing new</p>
										{:else if run.alert?.kind === 'unreported'}
											<p class="text-muted-foreground">Didn't say whether there's anything new</p>
										{/if}
										{#if error}
											<p
												class={cn(
													'line-clamp-2',
													stopped ? 'text-muted-foreground' : 'text-red-700/90 dark:text-red-300/90'
												)}
												title={error}
											>
												{error}
											</p>
										{/if}
										{#if !href}
											<p class="text-muted-foreground">Transcript removed</p>
										{:else if transcript === 'chat' && !waiting}
											<p class="flex items-center gap-1 text-muted-foreground">
												<MessageCircleIcon class="size-3" aria-hidden="true" />Opens in chat
											</p>
										{/if}
										{#if took}<p class="text-muted-foreground tabular-nums sm:hidden">
												Took {took}
											</p>{/if}
									</div>
								</div>
								{#if run.status === 'running' || waiting}
									<!-- Above the row link's click target; a question's actions wrap below the text on phones. -->
									<div
										class={cn(
											'relative z-10 flex shrink-0 gap-2 self-center',
											waiting && 'max-sm:order-last max-sm:basis-full max-sm:pl-11'
										)}
									>
										{#if waiting && href}
											<Button {href} size="sm" aria-label="Reply to {label}">Reply</Button>
										{/if}
										<Button
											variant="outline"
											size="sm"
											disabled={stopBusy === run.id}
											aria-label="{waiting ? 'Dismiss' : 'Stop'} {label}"
											onclick={() => stopRun(run)}
										>
											{#if stopBusy === run.id}
												{waiting ? 'Dismissing…' : 'Stopping…'}
											{:else}
												{waiting ? 'Dismiss' : 'Stop'}
											{/if}
										</Button>
									</div>
								{/if}
								<!-- One right-aligned column, so durations line up under each other. -->
								<div class="hidden shrink-0 items-center gap-2 self-center sm:flex">
									<span
										class="min-w-14 text-right text-xs text-muted-foreground tabular-nums"
										title={took ? 'Duration' : undefined}>{took ?? ''}</span
									>
									{#if href}
										<ChevronRightIcon class="size-4 text-muted-foreground/70" aria-hidden="true" />
									{:else}
										<span class="size-4" aria-hidden="true"></span>
									{/if}
								</div>
								{#if href}
									<ChevronRightIcon
										class="size-4 shrink-0 self-center text-muted-foreground/70 sm:hidden"
										aria-hidden="true"
									/>
								{/if}
							</li>
						{/each}
					</ul>
				{/if}
				{#if data.runs.length >= 50}
					<p class="px-1 text-xs text-muted-foreground">Showing the 50 most recent runs.</p>
				{/if}
			{/if}
		</section>
	</div>
</div>
