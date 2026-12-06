<script lang="ts">
	import ListChecksIcon from '@lucide/svelte/icons/list-checks';
	import CheckIcon from '@lucide/svelte/icons/check';
	import FlagIcon from '@lucide/svelte/icons/flag';
	import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
	import WidgetCard from './widget-card.svelte';
	import { cn } from '$lib/utils.js';
	import { daysBetween } from './mealplan-payload.js';
	import { parseTodos, type Priority, type Todo } from './todos-payload.js';

	/**
	 * A ```todos fence: reminders, tasks and to-dos, e.g. Apple Reminders
	 * items from a reminders tool. Payload: `{ title?, timeZone?, items: [{ title,
	 * done?, due?, priority?, flagged?, notes?, list?, color? }] }` or a bare array.
	 * Read-only: the circles show state, ticking happens through the assistant.
	 */
	type Props = {
		code: string;
		isIncomplete: boolean;
		/** Overrides for tests; default to the current time and the browser's zone. */
		now?: number;
		viewerTimeZone?: string;
	};

	let { code, isIncomplete, now, viewerTimeZone }: Props = $props();

	const data = $derived(isIncomplete ? null : parseTodos(code, viewerTimeZone));
	const zone = $derived(data?.timeZone ?? viewerTimeZone);
	const today = $derived(
		new Intl.DateTimeFormat('en-CA', { timeZone: zone }).format(now ?? Date.now())
	);
	const nowTime = $derived(
		new Intl.DateTimeFormat('en-GB', {
			timeZone: zone,
			hour: '2-digit',
			minute: '2-digit',
			hourCycle: 'h23'
		}).format(now ?? Date.now())
	);

	const utc = (day: string) => new Date(`${day}T12:00:00Z`);
	const fmt = (opts: Intl.DateTimeFormatOptions) =>
		new Intl.DateTimeFormat(undefined, { ...opts, timeZone: 'UTC' });
	// One date style throughout ("Thu, Dec 10"), with the year only when it isn't this one.
	const shortDate = fmt({ weekday: 'short', month: 'short', day: 'numeric' });
	const yearDate = fmt({ weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
	const timeFmt = new Intl.DateTimeFormat(undefined, {
		hour: 'numeric',
		minute: '2-digit',
		timeZone: 'UTC'
	});
	const time = (hhmm: string) => timeFmt.format(new Date(`2000-01-01T${hhmm}:00Z`));

	function overdue(t: Todo): boolean {
		if (!t.due || t.done) return false;
		return t.due.date < today || (t.due.date === today && !!t.due.time && t.due.time <= nowTime);
	}

	function dueLabel(t: Todo): string | null {
		if (!t.due) return null;
		const d = daysBetween(today, t.due.date);
		const day =
			d === 0
				? 'Today'
				: d === 1
					? 'Tomorrow'
					: d === -1
						? 'Yesterday'
						: t.due.date.slice(0, 4) === today.slice(0, 4)
							? shortDate.format(utc(t.due.date))
							: yearDate.format(utc(t.due.date));
		return t.due.time ? `${day}, ${time(t.due.time)}` : day;
	}

	/**
	 * Priority as Reminders' exclamation marks before the title; low priority isn't worth the
	 * noise. Red is kept for what needs attention (high priority, overdue), nothing else.
	 */
	const PRIORITY: Partial<Record<Priority, { label: string; marks: string; class: string }>> = {
		high: { label: 'High priority', marks: '!!!', class: 'text-red-600 dark:text-red-400' },
		medium: { label: 'Medium priority', marks: '!!', class: 'text-muted-foreground' }
	};

	const overdueCount = $derived(
		data?.groups.reduce((n, g) => n + g.open.filter(overdue).length, 0) ?? 0
	);
	/** A single named list titles the card itself rather than a lone group header. */
	const singleList = $derived(data?.groups.length === 1 ? data.groups[0].name : null);
	const title = $derived(data?.title ?? singleList ?? 'Reminders');
	const subtitle = $derived.by(() => {
		if (!data) return null;
		const parts = [
			data.title && singleList && singleList !== data.title ? singleList : null,
			overdueCount ? `${overdueCount} overdue` : null
		];
		return parts.filter(Boolean).join(' · ') || null;
	});
	const meta = $derived(
		data && data.open + data.done === 0
			? null
			: data
				? [`${data.open} open`, data.done ? `${data.done} completed` : null]
						.filter(Boolean)
						.join(' · ')
				: 'Loading…'
	);
</script>

{#snippet item(t: Todo)}
	{@const late = overdue(t)}
	{@const due = dueLabel(t)}
	{@const priority = t.priority && !t.done ? PRIORITY[t.priority] : undefined}
	<li class="flex min-w-0 gap-3 px-2.5 py-2">
		<!-- A Reminders-style circle, neutral so it doesn't compete with priority and overdue;
		     filled when done. Display only: ticking happens through the assistant, so it's an
		     image, not a checkbox. The list's colour stays on its group heading. -->
		<span
			role="img"
			aria-label={t.done ? 'Completed' : late ? 'Not completed, overdue' : 'Not completed'}
			title={t.done ? 'Completed' : 'Not completed'}
			class={cn(
				'mt-px flex size-[18px] shrink-0 items-center justify-center rounded-full border-[1.5px]',
				t.done
					? 'border-transparent bg-muted-foreground/70 text-background'
					: late
						? 'border-red-500 dark:border-red-400'
						: 'border-muted-foreground/45'
			)}
		>
			{#if t.done}<CheckIcon class="size-3" strokeWidth={3} aria-hidden="true" />{/if}
		</span>
		<div class="flex min-w-0 flex-1 flex-col gap-0.5">
			<div class="flex min-w-0 items-start gap-2">
				<p
					class={cn(
						'min-w-0 flex-1 text-sm leading-snug text-pretty break-words',
						t.done && 'text-muted-foreground line-through decoration-muted-foreground/50'
					)}
				>
					{#if priority}<span
							class={cn('mr-1.5 font-semibold tracking-tight', priority.class)}
							role="img"
							aria-label={priority.label}
							title={priority.label}>{priority.marks}</span
						>{/if}{t.title}{#if t.flagged && !t.done}<FlagIcon
							class="mb-0.5 ml-1.5 inline size-3.5 fill-orange-500 text-orange-500"
							aria-label="Flagged"
						/>{/if}
				</p>
			</div>
			{#if t.notes}
				<p class="line-clamp-2 text-xs text-pretty text-muted-foreground" title={t.notes}>
					{t.notes}
				</p>
			{/if}
			{#if due && !t.done}
				<p
					class={cn(
						'text-xs tabular-nums',
						late ? 'font-medium text-red-600 dark:text-red-400' : 'text-muted-foreground'
					)}
				>
					{late ? `Overdue · ${due}` : due}
				</p>
			{/if}
		</div>
	</li>
{/snippet}

<WidgetCard
	icon={ListChecksIcon}
	status={data || isIncomplete ? 'ready' : 'error'}
	loadingLabel="Loading reminders…"
	errorLabel="Could not render reminders"
	raw={code}
	{title}
	{subtitle}
	{meta}
>
	{#if !data}
		<div class="flex flex-col gap-1 p-1.5" role="status" aria-busy="true">
			<span class="sr-only">Loading reminders…</span>
			{#each { length: 3 }, i (i)}
				<div class="flex items-center gap-3 px-2.5 py-2" aria-hidden="true">
					<div
						class="size-[18px] animate-pulse rounded-full bg-muted-foreground/15 motion-reduce:animate-none"
					></div>
					<div
						class="h-3 w-1/2 animate-pulse rounded-full bg-muted-foreground/15 motion-reduce:animate-none"
					></div>
				</div>
			{/each}
		</div>
	{:else if data.open + data.done === 0}
		<div class="flex flex-col items-center gap-2 px-4 py-4 text-center">
			<span
				class="flex size-9 items-center justify-center rounded-full bg-emerald-500/12 text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-300"
				aria-hidden="true"
			>
				<CheckIcon class="size-4" strokeWidth={2.5} />
			</span>
			<p class="text-sm text-muted-foreground">Nothing to do.</p>
		</div>
	{:else}
		<div class="flex flex-col p-1.5">
			{#each data.groups as group (group.name ?? '')}
				{#if data.groups.length > 1}
					<h4
						class="flex items-center gap-2 px-2.5 pt-3 pb-1 text-xs font-semibold text-foreground"
					>
						<span
							class="size-2 shrink-0 rounded-full bg-muted-foreground/70 dark:bg-muted-foreground"
							style:background-color={group.color}
							aria-hidden="true"
						></span>
						<span class="truncate">{group.name ?? 'Other'}</span>
					</h4>
				{/if}
				{#if group.open.length}
					<ul class="flex flex-col">
						{#each group.open as t (t.key)}
							{@render item(t)}
						{/each}
					</ul>
				{:else if data.groups.length > 1}
					<p class="px-2.5 py-2 text-xs text-muted-foreground">All done.</p>
				{/if}
				{#if group.done.length}
					<!-- Completed items stay out of the way unless nothing is open. -->
					<details class="group/done" open={group.open.length === 0}>
						<summary
							class="flex min-h-8 w-fit cursor-pointer list-none items-center gap-1 rounded-md px-2.5 text-[13px] text-muted-foreground select-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none [&::-webkit-details-marker]:hidden"
						>
							<ChevronRightIcon
								class="mx-0.5 size-3.5 transition-transform group-open/done:rotate-90 motion-reduce:transition-none"
								aria-hidden="true"
							/>
							{group.done.length} completed
						</summary>
						<ul class="flex flex-col">
							{#each group.done as t (t.key)}
								{@render item(t)}
							{/each}
						</ul>
					</details>
				{/if}
			{/each}
		</div>
	{/if}
</WidgetCard>
