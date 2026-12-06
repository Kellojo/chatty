<script lang="ts">
	import { SvelteSet } from 'svelte/reactivity';
	import TicketIcon from '@lucide/svelte/icons/ticket';
	import CalendarDaysIcon from '@lucide/svelte/icons/calendar-days';
	import MapPinIcon from '@lucide/svelte/icons/map-pin';
	import ClockIcon from '@lucide/svelte/icons/clock';
	import ArrowUpRightIcon from '@lucide/svelte/icons/arrow-up-right';
	import WidgetCard from './widget-card.svelte';
	import LinkSafetyModal from './link-safety-modal.svelte';
	import { cn } from '$lib/utils.js';
	import { daysBetween } from './mealplan-payload.js';
	import { parseEvents, type EventItem, type EventStatus } from './events-payload.js';

	/**
	 * A ```events fence: concerts, festivals, games, shows, or entries from
	 * the user's calendar. Payload: `{ title?, timeZone?, events: [{ title, start,
	 * end?, allDay?, venue?, city?, lineup?, category?, image?, url?, price?,
	 * status?, doors?, notes?, calendar?, color? }] }`. Events of one day share
	 * a date tile, so a day's agenda reads as one block.
	 */
	type Props = {
		code: string;
		isIncomplete: boolean;
		/** Overrides for tests; default to the current time and the browser's zone. */
		now?: number;
		viewerTimeZone?: string;
	};

	let { code, isIncomplete, now, viewerTimeZone }: Props = $props();

	const list = $derived(isIncomplete ? null : parseEvents(code, viewerTimeZone));
	const zone = $derived(list?.timeZone ?? viewerTimeZone);
	const today = $derived(
		new Intl.DateTimeFormat('en-CA', { timeZone: zone }).format(now ?? Date.now())
	);
	/** The wall-clock time in the events' zone, to tell today's finished entries from running ones. */
	const nowTime = $derived(
		new Intl.DateTimeFormat('en-GB', {
			timeZone: zone,
			hour: '2-digit',
			minute: '2-digit',
			hourCycle: 'h23'
		}).format(now ?? Date.now())
	);
	/** Calendar entries (from a calendar tool) rather than things to buy tickets for. */
	const isCalendar = $derived(
		list ? list.events.some((e) => e.calendar || e.color) : /"(calendar|color)"\s*:/.test(code)
	);

	const utc = (day: string) => new Date(`${day}T12:00:00Z`);
	const fmt = (opts: Intl.DateTimeFormatOptions) =>
		new Intl.DateTimeFormat(undefined, { ...opts, timeZone: 'UTC' });
	const monthShort = fmt({ month: 'short' });
	const monthLong = fmt({ month: 'long', year: 'numeric' });
	const weekday = fmt({ weekday: 'short' });
	const fullDate = fmt({ weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
	const rangeFmt = fmt({ month: 'short', day: 'numeric' });
	/** A header date that fits a phone-width card ("Sat, Dec 5"); the year only when it isn't this one. */
	const headerDate = (day: string) =>
		fmt({
			weekday: 'short',
			month: 'short',
			day: 'numeric',
			...(day.slice(0, 4) === today.slice(0, 4) ? {} : { year: 'numeric' })
		}).format(utc(day));
	const timeFmt = new Intl.DateTimeFormat(undefined, {
		hour: 'numeric',
		minute: '2-digit',
		timeZone: 'UTC'
	});

	const time = (hhmm: string) => timeFmt.format(new Date(`2000-01-01T${hhmm}:00Z`));

	function timeLabel(e: EventItem): string | null {
		if (!e.start.time)
			return e.allDay && !(e.end && e.end.date !== e.start.date) ? 'All day' : null;
		if (e.end?.time && e.end.date === e.start.date)
			return `${time(e.start.time)} – ${time(e.end.time)}`;
		return time(e.start.time);
	}

	function relative(e: EventItem): { label: string; past: boolean; now: boolean } | null {
		const lastDay = e.end?.date ?? e.start.date;
		if (lastDay < today) return { label: 'Past', past: true, now: false };
		const d = daysBetween(today, e.start.date);
		if (d < 0) {
			// Under way: say when it wraps up rather than just "now".
			const left = daysBetween(today, lastDay);
			const label =
				left === 0
					? 'Ends today'
					: left < 7
						? `On until ${weekday.format(utc(lastDay))}`
						: `On until ${rangeFmt.format(utc(lastDay))}`;
			return { label, past: false, now: true };
		}
		if (d === 0) {
			// Only a known end time says an entry is over; a concert without one may still be on.
			const endTime = e.end?.date === e.start.date ? e.end.time : null;
			if (e.start.time && endTime) {
				if (nowTime >= endTime) return { label: 'Ended', past: true, now: false };
				if (nowTime >= e.start.time) return { label: 'Now', past: false, now: true };
			}
			return { label: 'Today', past: false, now: true };
		}
		if (d === 1) return { label: 'Tomorrow', past: false, now: false };
		// Up to a month out a countdown still helps; further than that the tile says enough.
		if (d <= 31) return { label: `In ${d} days`, past: false, now: false };
		return null;
	}

	const AMBER = 'bg-amber-500/12 text-amber-700 dark:bg-amber-400/15 dark:text-amber-300';
	const STATUS: Record<EventStatus, { label: string; class: string }> = {
		soldout: { label: 'Sold out', class: 'bg-muted text-muted-foreground' },
		few: { label: 'Few tickets left', class: AMBER },
		cancelled: { label: 'Cancelled', class: 'bg-destructive/10 text-destructive' },
		// Sky, not amber: a moved date is news, not scarcity.
		postponed: {
			label: 'Postponed',
			class: 'bg-sky-500/12 text-sky-700 dark:bg-sky-400/15 dark:text-sky-300'
		},
		free: {
			label: 'Free',
			class: 'bg-emerald-500/12 text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-300'
		}
	};

	/** Several events on one day: the header carries the date, so rows drop the tile. */
	/** One right-hand column for price and Tickets on every row once any row has them, so they line up. */
	const actionCol = $derived(
		!!list && list.events.some((e) => e.url || (e.price && e.status !== 'free'))
	);

	const singleDay = $derived(
		!!list && list.total > 1 && list.months.length === 1 && list.months[0].days.length === 1
	);

	const subtitle = $derived.by(() => {
		// One event: its own row (and tile) already carries the date.
		if (!list || list.total === 1) return null;
		const first = list.events[0]?.start.date;
		if (!first) return null;
		if (singleDay) {
			const rel = dayRel(first)?.label;
			const near = rel === 'Today' || rel === 'Tomorrow' ? rel : null;
			const date = headerDate(first);
			return near && near !== list.title ? `${near} · ${date}` : date;
		}
		const last = list.events.reduce(
			(max, e) => ((e.end?.date ?? e.start.date) > max ? (e.end?.date ?? e.start.date) : max),
			first
		);
		return first === last ? headerDate(first) : rangeFmt.formatRange(utc(first), utc(last));
	});

	/** No countdown to a cancelled or postponed date: the badge says what's going on. */
	function rowRel(e: EventItem) {
		const rel = relative(e);
		return (e.status === 'cancelled' || e.status === 'postponed') && !rel?.past ? null : rel;
	}

	/** What a day says on its own ("Today", "In 3 days"), shown once above a day's events. */
	const dayRel = (date: string) =>
		relative({ start: { date, time: null }, end: null } as EventItem);

	const linkLabel = (e: EventItem) =>
		e.status === 'cancelled' || e.status === 'soldout' || e.status === 'postponed'
			? 'Details'
			: 'Tickets';

	const failedImages = new SvelteSet<string>();

	let pendingUrl = $state<string | null>(null);
	function intercept(event: MouseEvent, url: string) {
		if (event.type === 'auxclick' && event.button !== 1) return;
		event.preventDefault();
		pendingUrl = url;
	}
</script>

{#snippet dateTile(date: string, past: boolean, now: boolean)}
	<!-- A calendar page: tinted month over a large day, weekday underneath. Today's
	     (or an ongoing festival's) page is tinted so it stands out in the list. -->
	<div
		class={cn(
			'flex w-12 shrink-0 flex-col items-center self-start rounded-xl py-1.5 text-center ring-1 ring-inset',
			now
				? 'bg-rose-500/10 ring-rose-500/30 dark:bg-rose-400/10 dark:ring-rose-400/20'
				: 'bg-muted/60 ring-border/60'
		)}
		aria-label={fullDate.format(utc(date))}
		role="img"
	>
		<span
			class={cn(
				'text-[10px] leading-3 font-semibold tracking-wider uppercase',
				past
					? 'text-muted-foreground'
					: now
						? 'text-rose-700 dark:text-rose-300'
						: 'text-rose-600 dark:text-rose-400'
			)}>{monthShort.format(utc(date))}</span
		>
		<span
			class={cn(
				'mt-0.5 text-xl leading-6 font-semibold tracking-tight tabular-nums',
				past && 'text-muted-foreground'
			)}>{Number(date.slice(8))}</span
		>
		<span class="text-[10px] leading-3 text-muted-foreground">{weekday.format(utc(date))}</span>
	</div>
{/snippet}

<WidgetCard
	icon={isCalendar ? CalendarDaysIcon : TicketIcon}
	class="@container"
	status={list || isIncomplete ? 'ready' : 'error'}
	loadingLabel="Loading events…"
	errorLabel="Could not render events"
	raw={code}
	title={list?.title ?? (isCalendar ? 'Calendar' : 'Events')}
	{subtitle}
	meta={list?.total === 1 || list?.total === 0
		? null
		: list
			? `${list.events.length < list.total ? `${list.events.length} of ${list.total}` : list.total} ${list.total === 1 ? 'event' : 'events'}`
			: 'Loading…'}
>
	{#if !list}
		<div class="flex flex-col gap-0.5 p-1.5" role="status" aria-busy="true">
			<span class="sr-only">Loading events…</span>
			{#each { length: 3 }, i (i)}
				<div class="flex gap-3 px-2.5 py-2.5" aria-hidden="true">
					<div
						class={cn(
							'animate-pulse bg-muted-foreground/15 motion-reduce:animate-none',
							isCalendar ? 'h-11 w-1 rounded-full' : 'h-[62px] w-12 rounded-xl'
						)}
					></div>
					<div class="flex flex-1 flex-col gap-2 py-1">
						<div
							class="h-3 w-1/2 animate-pulse rounded-full bg-muted-foreground/15 motion-reduce:animate-none"
						></div>
						<div
							class="h-2.5 w-1/3 animate-pulse rounded-full bg-muted-foreground/10 motion-reduce:animate-none"
						></div>
						<div
							class="h-2.5 w-2/5 animate-pulse rounded-full bg-muted-foreground/10 motion-reduce:animate-none"
						></div>
					</div>
				</div>
			{/each}
		</div>
	{:else if list.total === 0}
		<p class="px-4 py-6 text-center text-sm text-muted-foreground">
			{isCalendar ? 'Nothing scheduled.' : 'No events found.'}
		</p>
	{:else}
		<div class="flex flex-col p-1.5">
			{#each list.months as month (month.key)}
				{#if list.months.length > 1}
					<h4
						class="px-2.5 pt-2.5 pb-1 text-[11px] font-medium tracking-wide text-muted-foreground uppercase"
					>
						{monthLong.format(utc(`${month.key}-01`))}
					</h4>
				{/if}
				<ol class="flex flex-col divide-y divide-border/50">
					{#each month.days as day (day.date)}
						{@const dr = dayRel(day.date)}
						{@const several = day.events.length > 1}
						{@const tileNow = day.events.some(
							(e) => e.status !== 'cancelled' && (e.start.date === today || rowRel(e)?.now)
						)}
						<li class="flex min-w-0 gap-3 px-2.5 py-2.5">
							{#if !singleDay}{@render dateTile(
									day.date,
									!tileNow &&
										day.events.every(
											(e) => rowRel(e)?.past || e.status === 'cancelled' || e.status === 'postponed'
										),
									tileNow
								)}{/if}
							<div class="flex min-w-0 flex-1 flex-col">
								{#if (several || isCalendar) && dr && !singleDay}
									<p
										class={cn(
											'pb-1.5 text-xs font-semibold',
											dr.past ? 'text-muted-foreground' : 'text-foreground'
										)}
									>
										{dr.label}
									</p>
								{/if}
								<ol class="flex flex-col gap-3">
									{#each day.events as event (event.key)}
										{@const rel = rowRel(event)}
										{@const showRel =
											rel && (!(several || isCalendar) || rel.label !== dr?.label) ? rel : null}
										{@const t = timeLabel(event)}
										{@const cancelled = event.status === 'cancelled'}
										{@const place = [event.venue, event.city].filter(Boolean).join(', ')}
										{@const span =
											event.end && event.end.date !== event.start.date
												? rangeFmt.formatRange(utc(event.start.date), utc(event.end.date))
												: null}
										{@const calEntry = !!(event.calendar || event.color)}
										{@const timeCol = calEntry && singleDay}
										{@const price =
											event.price && event.status !== 'free' && !rel?.past ? event.price : null}
										<li class="flex min-w-0 gap-3">
											{#if timeCol}
												<!-- A day's agenda scans by time: start time up front, end time under it. -->
												<div class="w-[4.5rem] shrink-0 text-xs leading-snug tabular-nums">
													{#if event.start.time}
														<p
															class={cn(
																'text-sm leading-snug font-medium',
																rel?.past || cancelled ? 'text-muted-foreground' : 'text-foreground'
															)}
														>
															{time(event.start.time)}
														</p>
														{#if event.end?.time && event.end.date === event.start.date}
															<p class="text-muted-foreground">{time(event.end.time)}</p>
														{/if}
													{:else if event.allDay}
														<p class="pt-0.5 text-muted-foreground">All day</p>
													{/if}
												</div>
											{/if}
											{#if event.color}
												<!-- The calendar's color, as in a calendar app's agenda. -->
												<span
													class={cn(
														'w-1 shrink-0 self-stretch rounded-full',
														rel?.past && 'opacity-60'
													)}
													style:background-color={event.color}
													aria-hidden="true"
												></span>
											{/if}
											<div class="flex min-w-0 flex-1 flex-col gap-0.5">
												<h5
													class={cn(
														'text-sm leading-snug font-medium text-pretty break-words',
														(cancelled || rel?.past) && 'text-muted-foreground',
														cancelled && 'line-through'
													)}
												>
													{event.title}
												</h5>
												{#if event.category || (event.calendar && !calEntry) || event.lineup.length}
													{@const about = [
														event.category,
														calEntry ? null : event.calendar,
														event.lineup.length ? `with ${event.lineup.join(', ')}` : null
													]
														.filter(Boolean)
														.join(' · ')}
													<p class="line-clamp-1 text-xs text-muted-foreground" title={about}>
														{about}
													</p>
												{/if}
												{#if calEntry}
													<!-- Calendar entries lead with the time, the agenda's scan key. Each later
													     part carries its own separator, so a wrapped line never ends on a dot. -->
													{@const parts = [
														t && !timeCol ? { text: t, strong: !rel?.past && !cancelled } : null,
														!t && !timeCol && event.allDay
															? { text: 'All day', strong: false }
															: null,
														span ? { text: span, strong: false } : null,
														event.calendar ? { text: event.calendar, strong: false } : null,
														showRel && showRel.label !== 'Now' && (showRel.past || showRel.now)
															? { text: showRel.label, strong: false }
															: null
													].filter((p) => p !== null)}
													<div
														class="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-muted-foreground"
													>
														{#each parts as part, i (i)}
															<span
																class={cn(
																	'whitespace-nowrap tabular-nums',
																	part.strong && 'text-foreground'
																)}
																>{#if i > 0}<span class="mr-1.5" aria-hidden="true">·</span
																	>{/if}{part.text}</span
															>
														{/each}
														{#if showRel?.label === 'Now'}
															<span
																class="inline-flex items-center gap-1 rounded-full bg-rose-500/12 px-1.5 py-px text-[11px] leading-4 font-medium text-rose-700 ring-1 ring-rose-500/20 ring-inset dark:bg-rose-400/15 dark:text-rose-200 dark:ring-rose-400/25"
															>
																<span class="size-1.5 rounded-full bg-current" aria-hidden="true"
																></span>Now</span
															>
														{/if}
														{#if event.status}
															<span
																class={cn(
																	'rounded-full px-1.5 py-px text-[11px] leading-4 font-medium whitespace-nowrap',
																	STATUS[event.status].class
																)}>{STATUS[event.status].label}</span
															>
														{/if}
													</div>
												{:else}
													<div
														class="mt-1 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground"
													>
														{#if span || showRel}
															<span class="whitespace-nowrap">
																{#if span}<span class="text-foreground">{span}</span
																	>{/if}{#if span && showRel}<span aria-hidden="true"
																		>&nbsp;·&nbsp;</span
																	>{/if}{#if showRel}<span
																		class={showRel.past
																			? 'text-muted-foreground'
																			: 'font-medium text-foreground'}>{showRel.label}</span
																	>{/if}
															</span>
														{/if}
														{#if event.status}
															<span
																class={cn(
																	'rounded-full px-1.5 py-px text-[11px] leading-4 font-medium whitespace-nowrap',
																	STATUS[event.status].class
																)}>{STATUS[event.status].label}</span
															>
														{/if}
														{#if t === 'All day'}
															<span class="whitespace-nowrap">All day</span>
														{:else if t}
															<span class="flex items-center gap-1 whitespace-nowrap tabular-nums">
																<ClockIcon class="size-3" aria-hidden="true" />
																{#if event.doors}Doors {time(event.doors)}&nbsp;· Show {t}{:else}{t}{/if}
															</span>
														{/if}
													</div>
												{/if}
												<!-- Where gets its own line, so every row reads when → where at any width. -->
												{#if place}
													<p class="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
														<MapPinIcon class="size-3 shrink-0" aria-hidden="true" />
														<span class="truncate" title={place}>{place}</span>
													</p>
												{/if}
												{#if event.notes}
													<p
														class="line-clamp-2 text-xs text-pretty text-muted-foreground"
														title={event.notes}
													>
														{event.notes}
													</p>
												{/if}
												{#if event.url || price}
													<div class="mt-1.5 flex items-center gap-1.5 text-xs @md:hidden">
														{#if price}
															<span class="whitespace-nowrap text-foreground tabular-nums"
																>{price}</span
															>
														{/if}
														{#if price && event.url}
															<span class="text-muted-foreground" aria-hidden="true">·</span>
														{/if}
														{#if event.url}
															<!-- eslint-disable svelte/no-navigation-without-resolve -- external ticket URL -->
															<a
																href={event.url}
																target="_blank"
																rel="noopener noreferrer"
																class="-my-1.5 inline-flex w-fit items-center gap-0.5 rounded-sm py-1.5 text-xs font-medium text-foreground underline decoration-border underline-offset-2 hover:decoration-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
																aria-label={`${linkLabel(event)} for ${event.title}, opens in a new tab`}
																onclick={(e) => intercept(e, event.url!)}
																onauxclick={(e) => intercept(e, event.url!)}
															>
																{linkLabel(event)}
																<ArrowUpRightIcon class="size-3.5" aria-hidden="true" />
															</a>
															<!-- eslint-enable svelte/no-navigation-without-resolve -->
														{/if}
													</div>
												{/if}
											</div>
											{#if event.image && !failedImages.has(event.image)}
												<img
													src={event.image}
													alt=""
													class="hidden aspect-square w-14 shrink-0 self-center rounded-lg object-cover ring-1 ring-border/60 @md:block dark:ring-white/10"
													loading="lazy"
													decoding="async"
													referrerpolicy="no-referrer"
													onerror={() => failedImages.add(event.image!)}
												/>
											{/if}
											{#if actionCol}
												<div
													class="hidden w-24 shrink-0 flex-col items-end justify-center gap-1 self-center @md:flex"
												>
													<!-- A fixed price slot (empty without one) keeps buttons aligned down the list. -->
													<span
														class="min-h-4 text-xs leading-4 whitespace-nowrap text-foreground tabular-nums"
														>{price ?? ''}</span
													>
													{#if event.url}
														<!-- eslint-disable svelte/no-navigation-without-resolve -- external ticket URL -->
														<a
															href={event.url}
															target="_blank"
															rel="noopener noreferrer"
															class="flex h-8 w-full items-center justify-center gap-1 rounded-lg border border-border px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
															aria-label={`${linkLabel(event)} for ${event.title}, opens in a new tab`}
															onclick={(e) => intercept(e, event.url!)}
															onauxclick={(e) => intercept(e, event.url!)}
														>
															{linkLabel(event)}
															<ArrowUpRightIcon class="size-3.5" aria-hidden="true" />
														</a>
														<!-- eslint-enable svelte/no-navigation-without-resolve -->
													{/if}
												</div>
											{/if}
										</li>
									{/each}
								</ol>
							</div>
						</li>
					{/each}
				</ol>
			{/each}
		</div>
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
