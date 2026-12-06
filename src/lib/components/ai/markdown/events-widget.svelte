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
	import { autoImageUrl } from './image-url.js';
	import { getTrustedImageHosts } from '$lib/state/trusted-image-hosts.svelte.js';
	import { getToolResultsContext } from '$lib/openui/tool-results.js';
	import {
		isCalendarList,
		parseEvents,
		type EventItem,
		type EventStatus
	} from './events-payload.js';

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
		list ? isCalendarList(list.events) : /"(calendar|color)"\s*:/.test(code)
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
		soldout: {
			label: 'Sold out',
			class: 'bg-muted text-foreground/80 ring-1 ring-border ring-inset'
		},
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
	const toolResults = getToolResultsContext();
	const trustedImageHosts = getTrustedImageHosts();

	/** A poster to show: inline, or a remote one this reply's tool results returned (via the proxy). */
	function imageSrc(e: EventItem): string | null {
		if (!e.image || failedImages.has(e.image)) return null;
		return e.image.startsWith('data:')
			? e.image
			: autoImageUrl(e.image, toolResults?.scope, trustedImageHosts?.hosts);
	}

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

{#snippet timePage(event: EventItem, muted: boolean)}
	<!-- A poster-less row under a day header: the tile carries the start time ("9:00" over "PM"). -->
	{@const parts = event.start.time ? time(event.start.time).split(/\s+/) : []}
	<div
		class="flex size-16 shrink-0 flex-col items-center justify-center self-start rounded-lg bg-foreground/[0.05] text-center ring-1 ring-border ring-inset @md:size-[4.5rem]"
	>
		{#if parts.length}
			<span
				class={cn(
					'text-lg leading-6 font-semibold tracking-tight tabular-nums',
					muted && 'text-muted-foreground'
				)}>{parts[0]}</span
			>
			{#if parts[1]}
				<span
					class="text-[10px] leading-3 font-semibold tracking-wider text-muted-foreground uppercase"
					>{parts.slice(1).join(' ')}</span
				>
			{/if}
		{:else if event.allDay}
			<span
				class="text-[10px] leading-3 font-semibold tracking-wider text-muted-foreground uppercase"
				>All day</span
			>
		{:else}
			<CalendarDaysIcon class="size-5 text-muted-foreground" aria-hidden="true" />
		{/if}
	</div>
{/snippet}

{#snippet datePage(date: string, muted: boolean)}
	<!-- An event without a poster: a calendar page the poster's size, so rows line up. -->
	<div
		class={cn(
			'flex size-16 shrink-0 flex-col items-center justify-center self-start rounded-lg text-center ring-1 ring-inset @md:size-[4.5rem]',
			'bg-foreground/[0.05] ring-border'
		)}
		aria-label={fullDate.format(utc(date))}
		role="img"
	>
		<span
			class={cn(
				'text-[10px] leading-3 font-semibold tracking-wider uppercase',
				muted ? 'text-muted-foreground' : 'text-rose-600 dark:text-rose-400'
			)}>{monthShort.format(utc(date))}</span
		>
		<span
			class={cn(
				'text-2xl leading-7 font-semibold tracking-tight tabular-nums',
				muted && 'text-muted-foreground'
			)}>{Number(date.slice(8))}</span
		>
		<span class="text-[10px] leading-3 text-muted-foreground">{weekday.format(utc(date))}</span>
	</div>
{/snippet}

{#snippet priceTag(price: string | null, soldOut: boolean)}
	{#if price}
		<span
			class={cn(
				'text-sm leading-5 font-semibold whitespace-nowrap tabular-nums @md:text-[15px]',
				soldOut ? 'text-foreground/60 line-through' : 'text-foreground'
			)}>{price}</span
		>
	{/if}
{/snippet}

{#snippet statusPill(status: EventStatus)}
	<span
		class={cn(
			'rounded-full px-1.5 py-px text-[11px] leading-4 font-medium whitespace-nowrap',
			STATUS[status].class
		)}>{STATUS[status].label}</span
	>
{/snippet}

{#snippet ticketLink(event: EventItem, kind: 'inline' | 'button' | 'row')}
	<!-- eslint-disable svelte/no-navigation-without-resolve -- external ticket URL -->
	<a
		href={event.url}
		target="_blank"
		rel="noopener noreferrer"
		class={kind === 'row'
			? 'absolute inset-0 z-10 rounded-xl transition-colors hover:bg-foreground/[0.03] focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none focus-visible:ring-inset active:bg-foreground/[0.06] @md:hidden'
			: kind === 'button'
				? 'inline-flex h-8 min-w-21 items-center justify-center gap-1 rounded-full bg-foreground/[0.08] pr-2.5 pl-3.5 text-xs font-semibold text-foreground transition-colors hover:bg-foreground/[0.14] focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none active:bg-foreground/[0.18]'
				: '-my-1.5 inline-flex w-fit items-center gap-0.5 rounded-sm py-1.5 text-xs font-medium text-foreground underline decoration-border underline-offset-2 hover:decoration-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none'}
		aria-label={`${linkLabel(event)} for ${event.title}, opens in a new tab`}
		onclick={(e) => intercept(e, event.url!)}
		onauxclick={(e) => intercept(e, event.url!)}
	>
		{#if kind !== 'row'}
			{linkLabel(event)}
			<ArrowUpRightIcon class="size-3.5" aria-hidden="true" />
		{/if}
	</a>
	<!-- eslint-enable svelte/no-navigation-without-resolve -->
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
							isCalendar ? 'h-11 w-1 rounded-full' : 'size-16 rounded-lg'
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
	{:else if !isCalendar}
		<!-- Ambient rows: each event leads with its poster (or a date page without one), and a
		     blurred copy of the poster tints the row, so a list of shows reads like the posters. -->
		<!-- More than one day: rows sit under day headers ("Today · Sun, Dec 6"), so every row
		     belongs to a visible day and leads with its time. -->
		{@const grouped = list.total > 1 && !singleDay}
		<div class="flex flex-col p-1.5">
			{#each list.months.flatMap((m) => m.days) as group, g (group.date)}
				{#if grouped}
					{@const dr = dayRel(group.date)}
					{@const isNear = dr?.label === 'Today' || dr?.label === 'Tomorrow'}
					<!-- "Past" only when nothing in the day is still running. -->
					{@const dayPast = group.events.every((e) => rowRel(e)?.past)}
					{@const note = isNear
						? headerDate(group.date)
						: dr && (!dr.past || dayPast)
							? dr.label
							: null}
					<h4
						class={cn(
							'flex items-center gap-2 px-2.5 pb-1.5 text-xs',
							g === 0 ? 'pt-1.5' : 'pt-4',
							dayPast && 'opacity-70'
						)}
					>
						<span
							class="inline-flex items-center gap-1.5 text-[13px] font-semibold text-foreground"
						>
							{#if dr?.label === 'Today'}<span
									class="size-1.5 rounded-full bg-rose-500 dark:bg-rose-400"
									aria-hidden="true"
								></span>{/if}{isNear ? dr!.label : headerDate(group.date)}</span
						>
						{#if note}<span class="text-muted-foreground">{note}</span>{/if}
						<span class="h-px flex-1 bg-border/60" aria-hidden="true"></span>
					</h4>
				{/if}
				<ol class="flex flex-col gap-1.5">
					{#each group.events as event (event.key)}
						{@const rel = rowRel(event)}
						{@const src = imageSrc(event)}
						{@const t = timeLabel(event)}
						{@const cancelled = event.status === 'cancelled'}
						{@const muted = cancelled || !!rel?.past}
						<!-- Sold out or moved: still worth a look, but quieter than what's on sale. -->
						{@const subdued = event.status === 'soldout' || event.status === 'postponed'}
						{@const place = [event.venue, event.city].filter(Boolean).join(', ')}
						{@const span =
							event.end && event.end.date !== event.start.date
								? rangeFmt.formatRange(utc(event.start.date), utc(event.end.date))
								: null}
						{@const price =
							event.price && event.status !== 'free' && !muted && event.status !== 'postponed'
								? event.price
								: null}
						{@const live = !!rel?.now && !muted}
						<!-- A show that's over has nothing left to buy. -->
						{@const link = rel?.past || cancelled ? null : event.url}
						<!-- With a poster the date isn't on the tile, so the row names the day. -->
						{@const near = !!rel && !rel.past && (rel.now || rel.label === 'Tomorrow')}
						<!-- Near days say so ("Today"); later ones carry the date, with the countdown beside it. -->
						{@const day =
							span ??
							(singleDay || grouped
								? null
								: near
									? rel!.label
									: src
										? headerDate(event.start.date)
										: null)}
						<!-- Under a day header a row adds only what's its own: "Now", "Ended", a running span's end. -->
						{@const extra =
							rel &&
							rel.label !== day &&
							!(singleDay && !rel.past && !rel.now) &&
							!(grouped && !(rel.label === 'Now' || rel.label === 'Ended' || (span && rel.now)))
								? span && rel.label === 'Today'
									? grouped
										? null
										: 'Starts today'
									: rel.label
								: null}
						<!-- Under a day header a poster-less row's tile shows the start time, not the date again. -->
						{@const timeTile = grouped && !src}
						{@const showT = !!t && !(timeTile && event.start.time && t === time(event.start.time))}
						<li
							class="relative isolate flex min-w-0 gap-3 overflow-hidden rounded-xl p-2.5 @md:gap-4"
						>
							{#if src}
								<img
									{src}
									alt=""
									aria-hidden="true"
									class={cn(
										'pointer-events-none absolute inset-0 -z-10 size-full scale-125 [mask-image:linear-gradient(to_right,black,rgb(0_0_0/0.55)_55%,transparent)] object-cover blur-3xl saturate-150',
										muted || subdued ? 'opacity-[0.06] grayscale' : 'opacity-25 dark:opacity-[0.26]'
									)}
									loading="lazy"
									decoding="async"
									referrerpolicy="no-referrer"
								/>
							{/if}
							<div class="shrink-0 self-start">
								{#if src}
									<img
										{src}
										alt=""
										class={cn(
											'size-16 rounded-lg object-cover shadow-md ring-1 ring-black/5 @md:size-[4.5rem] dark:ring-white/10',
											muted ? 'opacity-70 grayscale' : subdued && 'opacity-75 saturate-50'
										)}
										loading="lazy"
										decoding="async"
										referrerpolicy="no-referrer"
										onerror={() => failedImages.add(event.image!)}
									/>
								{:else}
									{#if timeTile}
										{@render timePage(event, muted)}
									{:else}
										{@render datePage(event.start.date, muted)}
									{/if}
								{/if}
							</div>
							<div class="flex min-w-0 flex-1 flex-col gap-0.5 self-center">
								<h5
									class={cn(
										'text-[15px] leading-snug font-semibold text-pretty break-words',
										muted && 'text-foreground/70'
									)}
								>
									{event.title}
								</h5>
								{#if event.category || event.lineup.length}
									{@const about = [
										event.category,
										event.lineup.length
											? `with ${event.lineup.slice(0, 3).join(', ')}${event.lineup.length > 3 ? ` +${event.lineup.length - 3}` : ''}`
											: null
									]
										.filter(Boolean)
										.join(' · ')}
									<p
										class="line-clamp-2 text-xs text-pretty text-foreground/70 @md:line-clamp-1"
										title={about}
									>
										{about}
									</p>
								{/if}
								<div
									class="mt-1 flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted-foreground"
								>
									{#if day}
										<span
											class={cn(
												'inline-flex items-center gap-1 rounded-md bg-foreground/[0.07] px-1.5 py-px text-[11px] leading-4 font-semibold whitespace-nowrap tabular-nums',
												muted ? 'text-muted-foreground' : 'text-foreground'
											)}
											>{#if live}<span
													class="size-1.5 rounded-full bg-rose-500 dark:bg-rose-400"
													aria-hidden="true"
												></span>{/if}{day}</span
										>
									{/if}
									{#if extra && rel?.past}
										<span
											class="rounded-full bg-muted px-1.5 py-px text-[11px] leading-4 font-medium whitespace-nowrap text-muted-foreground"
											>{extra}</span
										>
									{:else if extra}
										<!-- Under a dated chip the countdown is a nicety; narrow rows drop it to stay one line. -->
										<span
											class={cn(
												'inline-flex items-center gap-1 whitespace-nowrap',
												live && !day && 'font-medium text-foreground',
												day && !span && 'hidden @md:inline-flex'
											)}
											>{#if live && !day}<span
													class="size-1.5 rounded-full bg-rose-500 dark:bg-rose-400"
													aria-hidden="true"
												></span>{/if}{extra}</span
										>
									{/if}
									{#if t && showT}
										<span
											class={cn(
												'flex items-center gap-1 whitespace-nowrap tabular-nums',
												grouped && !muted && 'font-medium text-foreground'
											)}
										>
											{#if t !== 'All day'}<ClockIcon class="size-3" aria-hidden="true" />{/if}
											{#if event.doors}<span class="hidden @md:inline"
													>Doors {time(event.doors)}&nbsp;· Show
												</span>{/if}{t}
										</span>
									{/if}
									<!-- Narrow rows end the when-line with the price ("Free" in the same slot) and give
							     any other status a line of its own, so the when-line never wraps mid-way. -->
									{#if price}
										<span
											class={cn(
												'@md:hidden',
												(day || extra || showT) &&
													"before:mr-2.5 before:font-normal before:text-muted-foreground before:content-['·']"
											)}>{@render priceTag(price, event.status === 'soldout')}</span
										>
									{:else if event.status === 'free' && !muted}
										<span
											class="text-sm leading-5 font-semibold text-emerald-700 @md:hidden dark:text-emerald-400"
											>Free</span
										>
									{/if}
									{#if event.status}
										<!-- Wide rows with a price column show "Free" there instead. -->
										<span
											class={cn(
												'hidden',
												!(event.status === 'free' && actionCol && !muted) && '@md:inline-flex'
											)}>{@render statusPill(event.status)}</span
										>
									{/if}
								</div>
								{#if event.status && event.status !== 'free'}
									<div class="flex @md:hidden">{@render statusPill(event.status)}</div>
								{/if}
								{#if place}
									<p class="flex min-w-0 items-start gap-1 text-xs text-muted-foreground">
										<MapPinIcon class="mt-0.5 size-3 shrink-0" aria-hidden="true" />
										<span class="line-clamp-2 min-w-0 break-words @md:line-clamp-1" title={place}
											>{place}</span
										>
									</p>
								{/if}
								{#if event.notes}
									<p class="mt-0.5 line-clamp-2 text-xs text-muted-foreground" title={event.notes}>
										{event.notes}
									</p>
								{/if}
							</div>
							<!-- Narrow rows: the whole row opens the tickets and the arrow says so. Rows without a
					     link keep the arrow's slot, so every title wraps at the same width. -->
							<span
								class={cn(
									'grid size-8 shrink-0 place-items-center self-center rounded-full @md:hidden',
									link && 'bg-foreground/[0.06] text-foreground'
								)}
								aria-hidden="true"
							>
								{#if link}<ArrowUpRightIcon class="size-4" />{/if}
							</span>
							{#if link}
								{@render ticketLink(event, 'row')}
							{/if}
							{#if actionCol}
								<div
									class="hidden w-24 shrink-0 flex-col items-end justify-center gap-1.5 self-center @md:flex @xl:w-auto @xl:flex-row @xl:items-center @xl:gap-3"
								>
									<!-- A fixed price slot keeps every row's button at the same height; with room to
							     spare the price sits left of the button instead. -->
									<span class="flex min-h-5 items-center @xl:min-w-16 @xl:justify-end">
										{#if price}
											{@render priceTag(price, event.status === 'soldout')}
										{:else if event.status === 'free' && !muted}
											<span
												class="text-[15px] leading-5 font-semibold text-emerald-700 dark:text-emerald-400"
												>Free</span
											>
										{/if}
									</span>
									{#if link}
										{@render ticketLink(event, 'button')}
									{:else}
										<span class="h-8 @xl:w-21" aria-hidden="true"></span>
									{/if}
								</div>
							{/if}
						</li>
					{/each}
				</ol>
			{/each}
		</div>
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
															{@render ticketLink(event, 'inline')}
														{/if}
													</div>
												{/if}
											</div>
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
														{@render ticketLink(event, 'button')}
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
