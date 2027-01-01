<script lang="ts">
	import PlaneIcon from '@lucide/svelte/icons/plane';
	import ArrowUpRightIcon from '@lucide/svelte/icons/arrow-up-right';
	import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
	import WidgetCard from './widget-card.svelte';
	import LinkSafetyModal from './link-safety-modal.svelte';
	import { cn } from '$lib/utils.js';
	import {
		airportCode,
		airportName,
		foldFlights,
		fullAirport,
		isRoundTrip,
		parseFlights,
		sortFlights,
		splitPrice,
		stopsText,
		type Airport,
		type FlightLeg,
		type FlightOption,
		type FlightSort,
		type FlightTime
	} from './flights-payload.js';

	/**
	 * One flight, or several options to compare. Payload: `{ title?, flights: [{
	 * legs: [{ from, to, depart?, arrive?, airline?, flight?, duration?, stops? }],
	 * price?, cabin?, bags?, url?, notes? }] }` or a bare array. Each option shows a
	 * line per leg (times, stops on the way, duration) beside its price. What the
	 * options share (route, dates) is said once in the header.
	 */
	type Props = {
		code: string;
		isIncomplete: boolean;
		/** Override for tests; defaults to the current time. */
		now?: number;
	};

	let { code, isIncomplete, now }: Props = $props();

	const list = $derived(isIncomplete ? null : parseFlights(code));
	const several = $derived(!!list && list.options.length > 1);

	// ── Order and length ────────────────────────────────────────────────────────
	const SORT_LABELS: Record<FlightSort, string> = {
		price: 'Price',
		duration: 'Duration',
		departure: 'Departure'
	};
	/** Two options are compared at a glance; from three on, an order helps. */
	const sorts = $derived.by(() => {
		if (!list || list.options.length < 3) return [];
		// A lone order the list already has would be a button that does nothing.
		const [only, ...more] = list.sorts;
		const inOrder = sortFlights(list.options, only ?? null).every((o, i) => o === list.options[i]);
		return more.length === 0 && inOrder ? [] : list.sorts;
	});
	let sort = $state<FlightSort | null>(null);
	const sorted = $derived(list ? sortFlights(list.options, sort) : []);

	const COLLAPSED = 4;
	let expanded = $state(false);
	const collapsible = $derived(sorted.length > COLLAPSED + 1);
	const shown = $derived(collapsible && !expanded ? foldFlights(sorted, COLLAPSED) : sorted);

	/** Columns are kept on every row once any row fills them, so the rows line up. */
	const anyCarrier = $derived(sorted.some((o) => o.legs.some((l) => l.airline || l.flight)));
	/** Bare routes with a price are short enough to keep it beside them on narrow cards too. */
	const compact = $derived(
		sorted.every(
			(o) =>
				!o.url &&
				o.legs.length === 1 &&
				o.legs.every((l) => !l.airline && !l.flight && !l.depart.time && !l.arrive.time)
		)
	);
	const anyOffer = $derived(sorted.some((o) => o.price || o.url));

	// ── Dates and times: local to each airport, never converted ─────────────────
	const utc = (day: string) => new Date(`${day}T12:00:00Z`);
	const thisYear = $derived(new Date(now ?? Date.now()).getFullYear().toString());
	const dateFmt = (year: boolean) =>
		new Intl.DateTimeFormat(undefined, {
			weekday: 'short',
			month: 'short',
			day: 'numeric',
			...(year ? { year: 'numeric' } : {}),
			timeZone: 'UTC'
		});
	const day = (date: string) => dateFmt(date.slice(0, 4) !== thisYear).format(utc(date));
	const timeFmt = new Intl.DateTimeFormat(undefined, {
		hour: 'numeric',
		minute: '2-digit',
		timeZone: 'UTC'
	});
	const time = (hhmm: string) => timeFmt.format(new Date(`2000-01-01T${hhmm}:00Z`));

	const route = $derived(
		list?.route ? `${airportName(list.route.from)} → ${airportName(list.route.to)}` : null
	);
	const title = $derived(list?.title ?? route ?? 'Flights');
	const subtitle = $derived.by(() => {
		if (!list) return null;
		const dates = list.dates
			? list.dates.length === 1 || list.dates[0] === list.dates.at(-1)
				? day(list.dates[0])
				: `${day(list.dates[0])} – ${day(list.dates.at(-1)!)}`
			: null;
		// "Berlin to Lisbon" already says where; the line under it then only adds when.
		const named =
			!list.route ||
			[list.route.from, list.route.to].every((a) =>
				title.toLowerCase().includes(airportName(a).toLowerCase())
			);
		return [named ? null : route, dates].filter(Boolean).join(' · ') || null;
	});

	/** What tells an option's legs apart, minus the dates the header already gives for all. */
	function legLabel(option: FlightOption, i: number): string | null {
		const leg = option.legs[i];
		const direction = isRoundTrip(option) ? (i === 0 ? 'Outbound' : 'Return') : null;
		const needsDate = !list?.dates || (option.legs.length > 1 && !(several && direction));
		const date = needsDate && leg.depart.date ? day(leg.depart.date) : null;
		return [direction, date].filter(Boolean).join(' · ') || null;
	}

	/** The airline's two-character code from its flight number ("TP" in "TP 543"). */
	const carrierCode = (leg: FlightLeg) =>
		/^([A-Z][A-Z0-9]|[0-9][A-Z])\s?\d/.exec(leg.flight ?? '')?.[1] ?? null;

	/** "LH 177, LH 1168" breaks between flights, not inside a number. */
	const flightNumbers = (flight: string) => flight.replace(/\b([A-Z0-9]{2}) (?=\d)/g, '$1\u00a0');

	const shiftLabel = (n: number) =>
		n === 1
			? 'arrives the next day'
			: n === -1
				? 'arrives the day before'
				: `arrives ${Math.abs(n)} days ${n > 0 ? 'later' : 'earlier'}`;

	/** The price's figure and what it covers: as written, else that one price buys both ways. */
	function priceParts(option: FlightOption) {
		if (!option.price) return null;
		const { figure, rest } = splitPrice(option.price);
		return { figure, rest: rest ?? (isRoundTrip(option) ? 'round trip' : null) };
	}

	/** Names a booking link by what tells it apart: "Book Berlin to Lisbon, TAP 6:55 AM, €189". */
	function bookLabel(option: FlightOption): string {
		const [leg] = option.legs;
		const price = priceParts(option);
		const details = [
			[leg.airline, leg.depart.time && time(leg.depart.time)].filter(Boolean).join(' '),
			price && [price.figure, price.rest].filter(Boolean).join(' ')
		];
		return [
			`Book ${airportName(leg.from)} to ${airportName(leg.to)}`,
			...details.filter(Boolean),
			'opens in a new tab'
		].join(', ');
	}

	let pendingUrl = $state<string | null>(null);
	function intercept(event: MouseEvent, url: string) {
		if (event.type === 'auxclick' && event.button !== 1) return;
		event.preventDefault();
		pendingUrl = url;
	}
</script>

{#snippet endpoint(airport: Airport, at: FlightTime, shift: number, end: boolean)}
	<div class={cn('flex min-w-18 flex-col @2xl:w-26 @2xl:shrink-0', end && 'items-end text-right')}>
		{#if at.time}
			<span class="text-base leading-6 font-semibold tracking-tight whitespace-nowrap tabular-nums"
				>{time(at.time)}{#if shift}<sup
						class="ml-0.5 text-[11px] font-semibold text-foreground"
						title={shiftLabel(shift)}
						><span aria-hidden="true">{shift > 0 ? '+' : '−'}{Math.abs(shift)}</span><span
							class="sr-only">({shiftLabel(shift)})</span
						></sup
					>{/if}</span
			>
		{/if}
		<span
			class={cn(
				'max-w-28 truncate text-xs leading-4',
				at.time ? 'text-muted-foreground' : 'text-sm leading-6 font-semibold'
			)}
			title={fullAirport(airport)}>{airportCode(airport)}</span
		>
		<!-- The header names a route all options share; otherwise each one says where it goes. -->
		{#if !list?.route && airport.code && airport.name}
			<span class="max-w-28 truncate text-xs leading-4 text-muted-foreground" title={airport.name}
				>{airport.name}</span
			>
		{/if}
	</div>
{/snippet}

{#snippet path(leg: FlightLeg)}
	{@const stops = stopsText(leg)}
	<!-- Duration over the line, a dot per stop on it, the stops under it. -->
	<div class="flex min-w-0 flex-1 flex-col items-center text-center text-xs leading-4">
		<span class="min-h-4 text-muted-foreground tabular-nums">{leg.duration ?? ''}</span>
		<div class="my-1 flex w-full items-center" aria-hidden="true">
			<span class="h-px flex-1 bg-foreground/20"></span>
			{#each { length: Math.min(leg.stopCount ?? 0, 4) }, i (i)}
				<span class="size-2 shrink-0 rounded-full border-[1.5px] border-foreground/50 bg-card"
				></span>
				<span class="h-px flex-1 bg-foreground/20"></span>
			{/each}
			<PlaneIcon class="ml-1 size-3.5 shrink-0 rotate-45 text-muted-foreground" />
		</div>
		{#if stops}
			<span class="text-pretty text-muted-foreground">
				<span class={cn('whitespace-nowrap', leg.stopCount === 0 && 'text-foreground')}
					>{stops}</span
				>{#each leg.stops as stop, i (i)}{i === 0 ? ' · ' : ', '}<span
						class="whitespace-nowrap"
						title={fullAirport(stop.airport)}
						>{#if stop.layover}{stop.layover}&nbsp;in&nbsp;{/if}{airportCode(stop.airport)}</span
					>{/each}
			</span>
		{/if}
	</div>
{/snippet}

{#snippet carrier(leg: FlightLeg)}
	{@const code = carrierCode(leg)}
	<div class="flex min-w-0 items-center gap-2 @2xl:w-40 @2xl:shrink-0 @2xl:gap-2.5">
		<span
			class="flex size-6 shrink-0 items-center justify-center rounded-md bg-muted text-[10px] font-semibold text-muted-foreground @2xl:size-8 @2xl:rounded-lg @2xl:text-xs"
			aria-hidden="true"
			>{#if code}{code}{:else}<PlaneIcon class="size-3.5 @2xl:size-4" />{/if}</span
		>
		<div
			class="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-1.5 text-xs leading-4 @2xl:flex-col @2xl:items-stretch"
		>
			{#if leg.airline}
				<span class="line-clamp-3 min-w-0 font-medium break-words" title={leg.airline}
					>{leg.airline}</span
				>
			{/if}
			{#if leg.flight}
				<span class="min-w-0 break-words text-muted-foreground tabular-nums"
					>{flightNumbers(leg.flight)}</span
				>
			{/if}
		</div>
	</div>
{/snippet}

{#snippet tags(option: FlightOption)}
	{#if option.cheapest}
		<span
			class="rounded-full bg-emerald-500/12 px-1.5 py-px text-[11px] leading-4 font-medium text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-300"
			>Cheapest</span
		>
	{/if}
	{#if option.fastest}
		<span
			class="rounded-full bg-sky-500/12 px-1.5 py-px text-[11px] leading-4 font-medium text-sky-700 dark:bg-sky-400/15 dark:text-sky-300"
			>Fastest</span
		>
	{/if}
{/snippet}

<WidgetCard
	icon={PlaneIcon}
	class="@container"
	status={isIncomplete ? 'loading' : list ? 'ready' : 'error'}
	loadingLabel="Loading flights…"
	errorLabel="Could not render flights"
	skeletonClass="h-40"
	raw={code}
	{title}
	{subtitle}
	meta={several ? `${sorted.length} options` : null}
>
	{#if sorted.length === 0}
		<p class="px-4 py-6 text-center text-sm text-muted-foreground">No flights found.</p>
	{:else}
		{#if sorts.length}
			<div
				class="flex items-center gap-1 border-b border-border/60 px-4 py-1.5 text-xs"
				role="group"
				aria-label="Sort flights"
			>
				<span class="mr-1 text-muted-foreground" aria-hidden="true">Sort</span>
				{#each sorts as option (option)}
					<button
						type="button"
						aria-pressed={sort === option}
						class={cn(
							'h-8 rounded-full px-3 font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none',
							sort === option
								? 'bg-foreground/[0.08] text-foreground'
								: 'text-muted-foreground hover:bg-foreground/[0.04] hover:text-foreground'
						)}
						onclick={() => (sort = sort === option ? null : option)}>{SORT_LABELS[option]}</button
					>
				{/each}
			</div>
		{/if}
		<ol class="flex flex-col divide-y divide-border/60">
			{#each shown as option (option.key)}
				{@const extras = [option.cabin, option.bags].filter(Boolean).join(' · ')}
				<li
					class={cn(
						'flex min-w-0 gap-3 px-4 @2xl:gap-6',
						compact ? 'items-center py-3' : 'flex-col py-4 @2xl:flex-row'
					)}
				>
					<div class="flex min-w-0 flex-1 flex-col gap-3">
						{#each option.legs as leg, i (i)}
							{@const label = legLabel(option, i)}
							<div class="flex min-w-0 flex-col gap-1.5">
								{#if label}
									<p class="text-xs leading-4 font-medium text-muted-foreground">{label}</p>
								{/if}
								<div class="flex min-w-0 flex-col gap-2 @2xl:flex-row @2xl:items-center @2xl:gap-4">
									{#if leg.airline || leg.flight}
										{@render carrier(leg)}
									{:else if anyCarrier}
										<span class="hidden w-40 shrink-0 @2xl:block" aria-hidden="true"></span>
									{/if}
									<div class="flex min-w-0 flex-1 items-start gap-3">
										{@render endpoint(leg.from, leg.depart, 0, false)}
										{@render path(leg)}
										{@render endpoint(leg.to, leg.arrive, leg.dayShift, true)}
									</div>
								</div>
							</div>
						{/each}
						{#if extras || option.notes}
							<div
								class="flex flex-col gap-0.5 text-xs leading-4 text-pretty text-muted-foreground"
							>
								{#if extras}<p>{extras}</p>{/if}
								{#if option.notes}<p class="break-words">{option.notes}</p>{/if}
							</div>
						{/if}
					</div>
					{#if anyOffer}
						<!-- On narrow cards over the flight, so prices to compare keep one place whatever the
						     flight's height (a single flight leads with its route); beside it on wide ones. -->
						{@const price = priceParts(option)}
						<div
							class={cn(
								'flex min-w-0 gap-2 @2xl:w-28 @2xl:shrink-0',
								compact
									? 'w-20 shrink-0 flex-col items-end'
									: 'items-center @2xl:flex-col @2xl:items-end',
								!compact && several && 'order-first @2xl:order-none',
								!compact && legLabel(option, 0) && '@2xl:pt-5.5',
								!option.price && !option.url && !option.fastest && 'hidden @2xl:flex'
							)}
						>
							<div
								class={cn(
									'flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1',
									compact
										? 'flex-col items-end'
										: 'flex-1 @2xl:flex-none @2xl:flex-col @2xl:items-end'
								)}
							>
								{#if price}
									<p
										class={cn(
											'flex min-w-0 flex-wrap items-baseline gap-x-1',
											compact ? 'justify-end text-right' : '@2xl:justify-end @2xl:text-right'
										)}
									>
										<span
											class="text-base leading-6 font-semibold tracking-tight break-words tabular-nums"
											>{price.figure}</span
										>
										{#if price.rest}<span class="text-xs leading-4 text-muted-foreground"
												>{price.rest}</span
											>{/if}
									</p>
								{/if}
								{#if option.cheapest || option.fastest}
									<span
										class={cn('flex flex-wrap gap-1', compact ? 'justify-end' : '@2xl:justify-end')}
										>{@render tags(option)}</span
									>
								{/if}
							</div>
							{#if option.url}
								<!-- eslint-disable svelte/no-navigation-without-resolve -- external booking URL -->
								<a
									href={option.url}
									target="_blank"
									rel="noopener noreferrer"
									class="inline-flex h-8 shrink-0 items-center justify-center gap-1 rounded-full bg-foreground/[0.08] pr-2.5 pl-3.5 text-xs font-semibold text-foreground transition-colors hover:bg-foreground/[0.14] focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none active:bg-foreground/[0.18]"
									aria-label={bookLabel(option)}
									onclick={(e) => intercept(e, option.url!)}
									onauxclick={(e) => intercept(e, option.url!)}
								>
									Book
									<ArrowUpRightIcon class="size-3.5" aria-hidden="true" />
								</a>
								<!-- eslint-enable svelte/no-navigation-without-resolve -->
							{/if}
						</div>
					{:else if option.fastest}
						<div class="flex @2xl:w-28 @2xl:shrink-0 @2xl:justify-end">{@render tags(option)}</div>
					{/if}
				</li>
			{/each}
		</ol>
		{#if list?.skipped}
			<p class="border-t border-border/60 px-4 py-2.5 text-xs text-muted-foreground">
				{list.skipped === 1 ? '1 option' : `${list.skipped} options`} couldn’t be shown: incomplete details.
			</p>
		{/if}
		{#if collapsible}
			<button
				type="button"
				class="flex h-10 w-full items-center justify-center gap-1 border-t border-border/60 text-xs font-medium text-muted-foreground transition-colors hover:bg-foreground/[0.03] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none focus-visible:ring-inset"
				aria-expanded={expanded}
				onclick={() => (expanded = !expanded)}
			>
				{expanded ? 'Show fewer' : `Show all ${sorted.length}`}
				<ChevronDownIcon
					class={cn(
						'size-3.5 transition-transform motion-reduce:transition-none',
						expanded && 'rotate-180'
					)}
					aria-hidden="true"
				/>
			</button>
		{/if}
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
