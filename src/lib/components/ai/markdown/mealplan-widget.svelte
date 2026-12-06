<script lang="ts">
	import { SvelteSet } from 'svelte/reactivity';
	import type { Component } from 'svelte';
	import UtensilsIcon from '@lucide/svelte/icons/utensils';
	import CoffeeIcon from '@lucide/svelte/icons/coffee';
	import SandwichIcon from '@lucide/svelte/icons/sandwich';
	import SoupIcon from '@lucide/svelte/icons/soup';
	import CookieIcon from '@lucide/svelte/icons/cookie';
	import UsersIcon from '@lucide/svelte/icons/users';
	import WidgetCard from './widget-card.svelte';
	import LinkSafetyModal from './link-safety-modal.svelte';
	import { cn } from '$lib/utils.js';
	import { autoImageUrl } from './image-url.js';
	import { getTrustedImageHosts } from '$lib/state/trusted-image-hosts.svelte.js';
	import { getToolResultsContext } from '$lib/openui/tool-results.js';
	import {
		daysBetween,
		parseMealPlan,
		type Meal,
		type PlanDay,
		type Slot
	} from './mealplan-payload.js';

	/**
	 * A ```mealplan fence: planned meals per day and slot, e.g. Norish's
	 * `get_week_planned_recipes` items passed through verbatim. Payload:
	 * `{ title?, from?, to?, items: [{ date, slot, recipeName|name, recipeImage|image?,
	 * servings?, calories?, minutes?, url? }] }` or a bare array of items.
	 */
	type Props = {
		code: string;
		isIncomplete: boolean;
		/** Overrides for tests; default to the current time and the browser's zone. */
		now?: number;
		viewerTimeZone?: string;
	};

	let { code, isIncomplete, now, viewerTimeZone }: Props = $props();

	const plan = $derived(isIncomplete ? null : parseMealPlan(code));

	const today = $derived(
		new Intl.DateTimeFormat('en-CA', { timeZone: viewerTimeZone }).format(now ?? Date.now())
	);

	/** Per-slot glyph and tint: the slot label and the photo-less tile share it, so slots scan by colour. */
	const SLOT_STYLE: Record<
		Slot,
		{ icon: Component<{ class?: string }>; text: string; tile: string }
	> = {
		Breakfast: {
			icon: CoffeeIcon,
			text: 'text-amber-700 dark:text-amber-300',
			tile: 'bg-amber-500/10 text-amber-700 ring-amber-500/25 dark:bg-amber-400/20 dark:text-amber-300 dark:ring-amber-400/30'
		},
		Lunch: {
			icon: SandwichIcon,
			text: 'text-emerald-700 dark:text-emerald-300',
			tile: 'bg-emerald-500/10 text-emerald-700 ring-emerald-500/25 dark:bg-emerald-400/20 dark:text-emerald-300 dark:ring-emerald-400/30'
		},
		Dinner: {
			icon: SoupIcon,
			text: 'text-indigo-700 dark:text-indigo-300',
			tile: 'bg-indigo-500/10 text-indigo-700 ring-indigo-500/25 dark:bg-indigo-400/20 dark:text-indigo-300 dark:ring-indigo-400/30'
		},
		Snack: {
			icon: CookieIcon,
			text: 'text-sky-700 dark:text-sky-300',
			tile: 'bg-sky-500/10 text-sky-700 ring-sky-500/25 dark:bg-sky-400/20 dark:text-sky-300 dark:ring-sky-400/30'
		}
	};

	const utc = (day: string) => new Date(`${day}T12:00:00Z`);
	const fmt = (opts: Intl.DateTimeFormatOptions) =>
		new Intl.DateTimeFormat(undefined, { ...opts, timeZone: 'UTC' });
	const weekdayFmt = fmt({ weekday: 'short' });
	const longFmt = fmt({ weekday: 'long', month: 'long', day: 'numeric' });
	const rangeFmt = fmt({ month: 'short', day: 'numeric' });
	/** "Tue 8": enough to place a day inside the plan's range. */
	const shortDay = (day: string) => `${weekdayFmt.format(utc(day))} ${Number(day.slice(8))}`;

	function rangeLabel(from: string, to: string): string {
		if (from === to) return longFmt.format(utc(from));
		return rangeFmt.formatRange(utc(from), utc(to));
	}

	function relative(day: string): string | null {
		const d = daysBetween(today, day);
		return d === 0 ? 'Today' : d === 1 ? 'Tomorrow' : d === -1 ? 'Yesterday' : null;
	}

	const numFmt = new Intl.NumberFormat();

	function duration(min: number): string {
		const h = Math.floor(min / 60);
		const m = min % 60;
		return h ? (m ? `${h} h ${m} min` : `${h} h`) : `${m} min`;
	}

	/** Duration and calories after the slot; servings render separately with an icon. */
	function details(meal: Meal): string[] {
		const out: string[] = [];
		if (meal.minutes) out.push(duration(meal.minutes));
		if (meal.calories) out.push(`${numFmt.format(meal.calories)} kcal`);
		return out;
	}

	/** Total kcal, only when every meal has a calorie count (a partial sum would mislead). */
	const totalKcal = $derived.by(() => {
		const meals = plan?.days.flatMap((d) => d.meals) ?? [];
		if (meals.length === 0 || meals.some((m) => !m.calories)) return null;
		return meals.reduce((n, m) => n + m.calories!, 0);
	});

	/**
	 * Days to list: planned days on their own, and runs of empty days folded into
	 * one quiet line ("Tue – Thu"). Today always stands alone so it's never hidden in a run.
	 */
	type Row = { kind: 'day'; day: PlanDay } | { kind: 'empty'; dates: string[] };
	const rows = $derived.by((): Row[] => {
		const out: Row[] = [];
		for (const day of plan?.days ?? []) {
			const last = out.at(-1);
			if (day.meals.length > 0) out.push({ kind: 'day', day });
			else if (
				last?.kind === 'empty' &&
				day.date !== today &&
				last.dates.at(-1) !== today &&
				daysBetween(last.dates.at(-1)!, day.date) === 1
			)
				last.dates.push(day.date);
			else out.push({ kind: 'empty', dates: [day.date] });
		}
		return out;
	});

	const plannedDays = $derived(plan?.days.filter((d) => d.meals.length > 0).length ?? 0);

	const failedImages = new SvelteSet<string>();
	const toolResults = getToolResultsContext();
	const trustedImageHosts = getTrustedImageHosts();

	/** A photo to show: inline, or a remote one this reply's tool results returned (via the proxy). */
	function imageSrc(meal: Meal): string | null {
		if (!meal.image || failedImages.has(meal.image)) return null;
		return meal.image.startsWith('data:')
			? meal.image
			: autoImageUrl(meal.image, toolResults?.scope, trustedImageHosts?.hosts);
	}

	let pendingUrl = $state<string | null>(null);
	function intercept(event: MouseEvent, url: string) {
		if (event.type === 'auxclick' && event.button !== 1) return;
		event.preventDefault();
		pendingUrl = url;
	}
</script>

{#snippet dateCol(date: string, isToday: boolean, past: boolean)}
	<div class="flex w-10 shrink-0 flex-col items-center pt-1" aria-hidden="true">
		<span
			class={cn(
				'text-[11px] leading-4 font-semibold tracking-wide uppercase',
				isToday
					? 'text-rose-600 dark:text-rose-400'
					: past
						? 'text-foreground/60'
						: 'text-foreground/75'
			)}>{weekdayFmt.format(utc(date))}</span
		>
		<span
			class={cn(
				'mt-0.5 flex size-8 items-center justify-center rounded-full text-lg font-semibold tracking-tight tabular-nums',
				isToday && 'bg-rose-600 text-white dark:bg-rose-500',
				past && 'text-foreground/80'
			)}>{Number(date.slice(8))}</span
		>
	</div>
{/snippet}

<WidgetCard
	icon={UtensilsIcon}
	tileClass="bg-orange-500/12 text-orange-700 dark:bg-orange-400/15 dark:text-orange-300"
	class="@container"
	status={plan || isIncomplete ? 'ready' : 'error'}
	errorLabel="Could not render meal plan"
	raw={code}
	title={plan?.title ?? 'Meal plan'}
	subtitle={plan ? rangeLabel(plan.from, plan.to) : null}
	loadingLabel="Loading meal plan…"
	meta={plan
		? plan.total === 0
			? null
			: [
					`${plan.total} ${plan.total === 1 ? 'meal' : 'meals'}`,
					plan.days.length > 1 && `${plannedDays} ${plannedDays === 1 ? 'day' : 'days'} planned`,
					totalKcal && `${numFmt.format(totalKcal)} kcal`
				]
					.filter(Boolean)
					.join(' · ')
		: 'Loading…'}
>
	{#if !plan}
		<div class="flex flex-col gap-1 p-1.5" role="status" aria-busy="true">
			<span class="sr-only">Loading meal plan…</span>
			{#each { length: 3 }, i (i)}
				<div class="flex gap-3 px-2.5 py-2.5" aria-hidden="true">
					<div class="flex w-10 flex-col items-center gap-1.5 pt-1">
						<div
							class="h-2 w-6 animate-pulse rounded-full bg-muted-foreground/15 motion-reduce:animate-none"
						></div>
						<div
							class="h-5 w-5 animate-pulse rounded bg-muted-foreground/15 motion-reduce:animate-none"
						></div>
					</div>
					<div class="flex flex-1 items-center gap-3">
						<div
							class="size-14 animate-pulse rounded-xl bg-muted-foreground/15 motion-reduce:animate-none"
						></div>
						<div class="flex flex-1 flex-col gap-2">
							<div
								class="h-3 w-1/2 animate-pulse rounded-full bg-muted-foreground/15 motion-reduce:animate-none"
							></div>
							<div
								class="h-2.5 w-1/3 animate-pulse rounded-full bg-muted-foreground/10 motion-reduce:animate-none"
							></div>
						</div>
					</div>
				</div>
			{/each}
		</div>
	{:else if plan.total === 0}
		<p class="px-4 py-6 text-center text-sm text-muted-foreground">Nothing planned yet.</p>
	{:else}
		{@const single = plan.days.length === 1}
		<ol class="flex flex-col divide-y divide-border/60 py-1" aria-label={plan.title ?? 'Meal plan'}>
			{#each rows as row (row.kind === 'day' ? row.day.date : row.dates[0])}
				{#if row.kind === 'empty'}
					{@const first = row.dates[0]}
					{@const last = row.dates.at(-1)!}
					{@const isToday = first === today}
					{@const many = row.dates.length > 1}
					<!-- A run of empty days folds into one quiet line, so a sparse week stays scannable. -->
					<li
						class={cn(
							'flex items-center gap-3 px-4 py-2 text-xs',
							isToday && 'bg-rose-500/[0.05] dark:bg-rose-400/[0.08]'
						)}
					>
						<span class="sr-only"
							>{many
								? `${longFmt.format(utc(first))} to ${longFmt.format(utc(last))}`
								: `${longFmt.format(utc(first))}${isToday ? ', Today' : ''}`}: nothing planned</span
						>
						<!-- A dashed slot across the row, so a gap in the plan reads as intentional. -->
						<span
							class={cn(
								'flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5 rounded-lg border border-dashed px-3 py-1.5 text-muted-foreground',
								isToday ? 'border-rose-500/35 dark:border-rose-400/35' : 'border-foreground/15'
							)}
							aria-hidden="true"
						>
							<span
								class={cn(
									'font-semibold whitespace-nowrap tabular-nums',
									isToday
										? 'text-rose-700 dark:text-rose-300'
										: last < today
											? 'text-muted-foreground'
											: 'text-foreground/70'
								)}
								>{isToday ? 'Today' : shortDay(first)}{#if many}&nbsp;–&nbsp;{shortDay(
										last
									)}{/if}</span
							>
							<span>·</span>
							<span class="whitespace-nowrap">Nothing planned</span>
						</span>
					</li>
				{:else}
					{@const day = row.day}
					{@const rel = relative(day.date)}
					{@const isToday = day.date === today}
					{@const past = day.date < today}
					<li
						class={cn(
							'flex gap-3 px-4 py-3',
							isToday && 'bg-rose-500/[0.05] dark:bg-rose-400/[0.08]'
						)}
						aria-current={isToday ? 'date' : undefined}
					>
						<span class="sr-only">{longFmt.format(utc(day.date))}{rel ? `, ${rel}` : ''}</span>
						{#if !single}{@render dateCol(day.date, isToday, past)}{/if}
						<ul class="flex min-w-0 flex-1 flex-col gap-2.5">
							{#each day.meals as meal (meal.key)}
								{@const style = SLOT_STYLE[meal.slot]}
								{@const info = details(meal)}
								{@const src = imageSrc(meal)}
								<li class="flex min-w-0 items-start gap-3">
									{#if src}
										<!-- A blurred copy of the photo glows softly around it (kept within a few px of
										     the tile), like the events widget's posters. -->
										<div class="relative isolate shrink-0">
											<img
												{src}
												alt=""
												aria-hidden="true"
												class={cn(
													'pointer-events-none absolute inset-0 -z-10 size-full scale-105 rounded-2xl object-cover blur-md saturate-125',
													past ? 'opacity-15 dark:opacity-30' : 'opacity-25 dark:opacity-45'
												)}
												loading="lazy"
												decoding="async"
												referrerpolicy="no-referrer"
											/>
											<img
												{src}
												alt=""
												class={cn(
													'size-14 shrink-0 rounded-xl object-cover shadow-sm ring-1 ring-black/5 @md:size-16 dark:ring-white/10',
													past && 'opacity-90'
												)}
												loading="lazy"
												decoding="async"
												referrerpolicy="no-referrer"
												onerror={() => failedImages.add(meal.image!)}
											/>
										</div>
									{:else}
										<div
											class={cn(
												'flex size-14 shrink-0 items-center justify-center rounded-xl shadow-sm ring-1 ring-inset @md:size-16',
												style.tile
											)}
											aria-hidden="true"
										>
											<style.icon class="size-6 @md:size-7" />
										</div>
									{/if}
									<div class="flex min-w-0 flex-1 flex-col gap-0.5 self-center py-1">
										<span
											class={cn(
												'text-[11px] leading-4 font-semibold tracking-wide uppercase',
												style.text
											)}>{meal.slot}</span
										>
										{#if meal.url}
											<!-- eslint-disable svelte/no-navigation-without-resolve -- external recipe URL -->
											<a
												href={meal.url}
												target="_blank"
												rel="noopener noreferrer"
												class={cn(
													'line-clamp-2 w-fit rounded-sm text-sm leading-snug font-semibold break-words underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none @md:text-[15px]',
													'text-foreground'
												)}
												title={meal.name}
												onclick={(e) => intercept(e, meal.url!)}
												onauxclick={(e) => intercept(e, meal.url!)}>{meal.name}</a
											>
											<!-- eslint-enable svelte/no-navigation-without-resolve -->
										{:else}
											<span
												class={cn(
													'line-clamp-2 text-sm leading-snug font-semibold break-words @md:text-[15px]'
												)}
												title={meal.name}>{meal.name}</span
											>
										{/if}
										{#if meal.servings || info.length}
											<span
												class="flex min-w-0 flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground"
											>
												{#if meal.servings}
													<span class="flex items-center gap-1 whitespace-nowrap tabular-nums"
														><UsersIcon class="size-3" aria-hidden="true" />{meal.servings}<span
															class="sr-only">{meal.servings === 1 ? 'serving' : 'servings'}</span
														></span
													>
												{/if}
												{#each info as part, i (part)}
													<span class="flex items-center gap-1.5 whitespace-nowrap tabular-nums"
														>{#if i > 0 || meal.servings}<span aria-hidden="true">·</span
															>{/if}{part}</span
													>
												{/each}
											</span>
										{/if}
									</div>
								</li>
							{/each}
						</ul>
					</li>
				{/if}
			{/each}
		</ol>
	{/if}
</WidgetCard>

<LinkSafetyModal
	url={pendingUrl ?? ''}
	isOpen={pendingUrl !== null}
	onClose={() => (pendingUrl = null)}
	onConfirm={() => {
		if (pendingUrl) window.open(pendingUrl, '_blank', 'noreferrer');
	}}
/>
