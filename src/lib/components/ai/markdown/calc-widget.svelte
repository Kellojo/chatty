<script lang="ts">
	import CalculatorIcon from '@lucide/svelte/icons/calculator';
	import ArrowRightLeftIcon from '@lucide/svelte/icons/arrow-right-left';
	import ChartColumnIcon from '@lucide/svelte/icons/chart-column';
	import CopyIcon from '@lucide/svelte/icons/copy';
	import CheckIcon from '@lucide/svelte/icons/check';
	import type { Component } from 'svelte';
	import WidgetCard from './widget-card.svelte';
	import {
		capitalize,
		formatScaled,
		formatNumber,
		parseCalc,
		prettyExpression,
		prettyUnit,
		unitIsFlush,
		type CalcPayload,
		type Formatted,
		type Quantity
	} from './calc-payload.js';

	let { code, isIncomplete }: { code: string; isIncomplete: boolean } = $props();

	const data = $derived<CalcPayload | null>(isIncomplete ? null : parseCalc(code));

	type Kind = CalcPayload['kind'];
	/**
	 * A neutral card like Card / Stat / Table: the hero block uses the same muted fill as
	 * the sub-tiles, so the answer reads first and no kind gets its own colour.
	 */
	const KIND_ICON: Record<Kind, Component> = {
		calculate: CalculatorIcon,
		convert: ArrowRightLeftIcon,
		statistics: ChartColumnIcon
	};

	const NBSP = String.fromCharCode(0xa0);

	/** Value + unit as one string, with flush units (°C) and a no-break space otherwise. */
	function withUnit(value: string, unit: string): string {
		if (!unit) return value;
		return unitIsFlush(unit) ? `${value}${unit}` : `${value}${NBSP}${unit}`;
	}

	function quantityText(q: Quantity, sig: number): string {
		return withUnit(formatNumber(q.value, sig).text, prettyUnit(q.unit));
	}

	/**
	 * Hero font size steps down as the answer gets longer, so it never overflows. Capped at
	 * 48px so the answer leads without dwarfing the headers of the widgets around it.
	 */
	function heroSize(text: string): string {
		const n = text.length;
		if (n <= 13) return 'text-4xl @md:text-5xl';
		if (n <= 18) return 'text-3xl @md:text-4xl';
		if (n <= 26) return 'text-2xl @md:text-3xl';
		return 'text-xl @md:text-2xl';
	}

	// ── Copy ────────────────────────────────────────────────────────────────
	let copied = $state<string | null>(null);
	let copyTimer: ReturnType<typeof setTimeout> | undefined;
	async function copy(key: string, value: string) {
		try {
			await navigator.clipboard.writeText(value);
			copied = key;
			clearTimeout(copyTimer);
			copyTimer = setTimeout(() => (copied = null), 1600);
		} catch {
			// Clipboard unavailable (insecure context or denied) — nothing to do.
		}
	}

	// Long expressions scroll inside a capped box; fade the bottom edge while there's more below.
	let exprEl = $state<HTMLElement | null>(null);
	let exprOverflows = $state(false);
	$effect(() => {
		const el = exprEl;
		if (!el) return;
		const check = () => {
			exprOverflows = el.scrollHeight - el.scrollTop - el.clientHeight > 2;
		};
		check();
		const ro = new ResizeObserver(() => requestAnimationFrame(check));
		ro.observe(el);
		el.addEventListener('scroll', check, { passive: true });
		return () => {
			ro.disconnect();
			el.removeEventListener('scroll', check);
		};
	});

	// ── Statistics distribution strip ───────────────────────────────────────
	/** One dot column per ~9px of strip width, so dots never merge on narrow cards. */
	let stripWidth = $state(0);
	const dotCols = $derived(
		stripWidth > 0 ? Math.max(12, Math.min(48, Math.floor(stripWidth / 9))) : 36
	);
	const MAX_DOT_ROWS = 6;

	type Strip =
		| { mode: 'dots'; dots: Array<{ x: number; row: number; v: number }>; rows: number }
		| { mode: 'bars'; bars: number[] };

	const stats = $derived(data?.kind === 'statistics' ? data : null);
	const flat = $derived(stats ? stats.max === stats.min : false);

	/** Keeps a marker's label inside the strip: centred, or pinned to the near edge. */
	function anchor(x: number): string {
		if (x < 12) return 'translate-x-[-2px]';
		if (x > 88) return '-translate-x-full';
		return '-translate-x-1/2';
	}

	/** Position of a value on the strip's shared axis, in %. */
	function axis(v: number): number {
		if (!stats || flat) return 50;
		return ((v - stats.min) / (stats.max - stats.min)) * 100;
	}

	function binValues(values: number[], bins: number): number[] {
		const counts = new Array<number>(bins).fill(0);
		for (const v of values) {
			const i = flat ? Math.floor(bins / 2) : Math.floor((axis(v) / 100) * bins);
			counts[Math.min(bins - 1, i)]++;
		}
		return counts;
	}

	const strip = $derived.by((): Strip | null => {
		if (!stats) return null;
		if (stats.values) {
			const stacks = new Array<number>(dotCols).fill(0);
			const dots = stats.values.map((v) => {
				const col = flat ? Math.floor(dotCols / 2) : Math.round((axis(v) / 100) * (dotCols - 1));
				const row = stacks[col]++;
				return { x: flat ? 50 : (col / (dotCols - 1)) * 100, row, v };
			});
			const rows = Math.max(...stacks);
			if (rows <= MAX_DOT_ROWS) return { mode: 'dots', dots, rows };
			return { mode: 'bars', bars: binValues(stats.values, 24) };
		}
		if (stats.histogram) return { mode: 'bars', bars: stats.histogram };
		return null;
	});

	const statsSummary = $derived.by(() => {
		if (!stats) return '';
		const parts = [`n = ${stats.count}`, `mean = ${stats.mean}`];
		if (stats.median !== null) parts.push(`median = ${stats.median}`);
		parts.push(`min = ${stats.min}`, `max = ${stats.max}`);
		if (stats.stdev !== null) parts.push(`stdev = ${stats.stdev}`);
		return parts.join(', ');
	});

	/** Every statistic shares one precision, set by the dataset's largest magnitude. */
	function fmt(v: number): string {
		if (!stats) return '';
		return formatScaled(v, Math.max(Math.abs(stats.min), Math.abs(stats.max)));
	}

	const title = $derived(
		!data
			? null
			: data.kind === 'calculate'
				? 'Calculation'
				: data.kind === 'convert'
					? data.measure
						? `${capitalize(data.measure)} conversion`
						: 'Unit conversion'
					: 'Statistics'
	);

	const countLabel = $derived(
		stats
			? `${new Intl.NumberFormat().format(stats.count)} ${stats.count === 1 ? 'value' : 'values'}`
			: ''
	);
</script>

{#snippet copyButton(key: string, value: string, label: string)}
	<button
		type="button"
		class="flex size-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
		aria-label={copied === key ? 'Copied' : label}
		title={copied === key ? 'Copied' : label}
		onclick={() => copy(key, value)}
	>
		{#if copied === key}
			<CheckIcon class="size-4" aria-hidden="true" />
		{:else}
			<CopyIcon class="size-4" aria-hidden="true" />
		{/if}
	</button>
{/snippet}

{#snippet tile(label: string, value: string, sub?: string, full?: string)}
	<div
		class="flex min-w-0 flex-col gap-0.5 rounded-xl bg-muted/40 px-3 py-2.5 ring-1 ring-border/60 ring-inset"
	>
		<span class="text-xs leading-4 font-medium break-words text-muted-foreground">{label}</span>
		<span
			class="text-base font-semibold [overflow-wrap:anywhere] text-foreground tabular-nums"
			title={full ?? value}>{value}</span
		>
		{#if sub}
			<span class="truncate text-xs text-muted-foreground tabular-nums" title={sub}>{sub}</span>
		{/if}
	</div>
{/snippet}

{#snippet hero(f: Formatted, unit = '', full?: string)}
	{@const label = withUnit(
		f.sci ? `${f.sci.mantissa} times 10 to the ${f.sci.exponent}` : f.text,
		unit
	)}
	<p
		class="leading-[1.05] font-light tracking-tight [overflow-wrap:anywhere] text-foreground tabular-nums {heroSize(
			withUnit(f.text, unit)
		)}"
		title={full}
	>
		<span class="sr-only">{label}</span>
		<span aria-hidden="true"
			>{#if f.sci}{f.sci.mantissa}<span class="mx-[0.15em] text-[0.7em] text-muted-foreground"
					>×</span
				>10<sup class="ml-[0.05em] align-[0.75em] text-[0.45em] font-normal">{f.sci.power}</sup
				>{:else}{f.text}{/if}{#if unit}{unitIsFlush(unit) ? '' : NBSP}<span
					class="text-[0.6em] font-normal text-muted-foreground {unitIsFlush(unit)
						? 'ml-[0.08em]'
						: ''}">{unit}</span
				>{/if}</span
		>
	</p>
{/snippet}

<WidgetCard
	icon={data ? KIND_ICON[data.kind] : CalculatorIcon}
	status={data ? 'ready' : isIncomplete ? 'loading' : 'error'}
	loadingLabel="Calculating…"
	errorLabel="Could not render this result"
	skeletonClass="h-40"
	raw={code}
	{title}
	subtitle={stats ? countLabel : null}
	divided={false}
	class="@container"
>
	{#snippet meta()}
		{#if data?.kind === 'calculate'}
			{@render copyButton('result', String(data.result), 'Copy result')}
		{:else if data?.kind === 'convert'}
			{@render copyButton(
				'result',
				withUnit(String(data.to[0].value), prettyUnit(data.to[0].unit)),
				'Copy result'
			)}
		{:else if stats}
			{@render copyButton('result', statsSummary, 'Copy summary')}
		{/if}
	{/snippet}
	<span class="sr-only" aria-live="polite">{copied ? 'Copied to clipboard' : ''}</span>
	{#if data}
		{@const heroBlock = 'min-w-0 rounded-xl bg-muted/40 px-4 py-3 ring-1 ring-border/60 ring-inset'}
		<div class="flex flex-col px-4 pb-4">
			{#if data.kind === 'calculate'}
				<div class="{heroBlock} flex flex-col gap-2">
					{#if data.expression}
						<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
						<p
							bind:this={exprEl}
							tabindex={exprOverflows ? 0 : undefined}
							role={exprOverflows ? 'region' : undefined}
							aria-label={exprOverflows ? 'Expression' : undefined}
							class="max-h-20 overflow-y-auto font-mono text-sm @md:max-h-28 {exprOverflows
								? '[mask-image:linear-gradient(to_bottom,black_65%,transparent)]'
								: ''} rounded-sm leading-relaxed [overflow-wrap:anywhere] text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
						>
							<span class="sr-only">Expression: </span>{prettyExpression(data.expression)}
						</p>
					{/if}
					<div class="flex min-w-0 flex-col">
						<span class="text-xs font-medium text-muted-foreground">Result</span>
						<div class="flex min-w-0 items-baseline gap-2">
							<span
								class="text-2xl font-light text-muted-foreground @md:text-3xl"
								aria-hidden="true">=</span
							>
							{@render hero(formatNumber(data.result, 12))}
						</div>
					</div>
				</div>
			{:else if data.kind === 'convert'}
				{@const first = data.to[0]}
				{@const rest = data.to.slice(1)}
				{@const fromText =
					data.from.value !== undefined
						? withUnit(formatNumber(data.from.value, 10).text, prettyUnit(data.from.unit ?? ''))
						: (data.from.expression ?? '')}
				<div class="{heroBlock} flex flex-col gap-1">
					{#if fromText}
						<p class="text-lg [overflow-wrap:anywhere] text-muted-foreground tabular-nums">
							{fromText}{#if data.from.name}<span class="sr-only"> ({data.from.name})</span>{/if}
							<span aria-hidden="true">=</span>
						</p>
					{/if}
					{@render hero(formatNumber(first.value, 4), prettyUnit(first.unit), String(first.value))}
					{#if first.name}
						<p class="text-sm text-muted-foreground">{capitalize(first.name)}</p>
					{/if}
				</div>
				{#if rest.length > 0}
					<!-- Tiles share each row between them, so a lone or last tile fills its row. -->
					<ul class="mt-3 flex flex-wrap gap-2" aria-label="Other units">
						{#each rest as q, i (i)}
							<li class="grid min-w-0 flex-1 basis-32">
								{@render tile(
									capitalize(q.name ?? prettyUnit(q.unit)),
									quantityText(q, 4),
									undefined,
									withUnit(String(q.value), prettyUnit(q.unit))
								)}
							</li>
						{/each}
					</ul>
				{/if}
			{:else if stats}
				{@const single = flat}
				{@const close =
					stats.median !== null && Math.abs(axis(stats.mean) - axis(stats.median)) < 5}
				<div class="{heroBlock} flex flex-wrap items-end gap-x-3 gap-y-1">
					<div class="flex min-w-0 flex-col">
						<span class="text-xs font-medium text-muted-foreground"
							>{stats.count === 1 ? 'Value' : flat ? 'Every value' : 'Mean'}</span
						>
						{@render hero({ text: fmt(stats.mean) })}
					</div>
					{#if stats.stdev !== null && !single}
						<span
							class="pb-1.5 text-lg font-light text-muted-foreground tabular-nums"
							title="{stats.sample ? 'Sample' : 'Population'} standard deviation"
						>
							<span aria-hidden="true">±</span><span class="sr-only"
								>{stats.sample ? 'sample' : 'population'} standard deviation</span
							>
							{fmt(stats.stdev)}
							<span class="ml-0.5 text-xs font-medium" aria-hidden="true">SD</span>
						</span>
					{/if}
				</div>

				<!-- Distribution: every value (or a histogram) on one axis. The mean is labelled
				     above the track and the median below it, each right at its own tick; when they
				     sit within ~5% of the range they share one "Mean ≈ median" label. -->
				{#if strip && !single}
					{@const meanX = axis(stats.mean)}
					{@const medianX = stats.median !== null && !close ? axis(stats.median) : null}
					<div class="mt-3" aria-hidden="true">
						<div class="relative mx-1 h-4 text-[11px] leading-4 font-medium">
							<span
								class="absolute top-0 whitespace-nowrap text-foreground {anchor(meanX)}"
								style="left: {meanX}%">{close ? 'Mean ≈ median' : 'Mean'}</span
							>
						</div>
						<!-- Dot strips are only as tall as their tallest stack; histograms get a fixed 48px. -->
						<div
							class="relative mx-1"
							style="height: {strip.mode === 'dots' ? Math.max(28, 14 + strip.rows * 7) : 48}px"
							bind:clientWidth={stripWidth}
						>
							<!-- Faint track the dots sit on, with min/max ticks at its ends -->
							<div class="absolute inset-x-0 bottom-0 h-1 rounded-full bg-foreground/[0.06]"></div>
							<span class="absolute -bottom-1 left-0 h-3 w-px bg-foreground/20"></span>
							<span class="absolute right-0 -bottom-1 h-3 w-px bg-foreground/20"></span>
							{#if strip.mode === 'dots'}
								{#each strip.dots as d, i (i)}
									<span
										class="absolute size-[5px] -translate-x-1/2 rounded-full bg-foreground/30"
										style="left: {d.x}%; bottom: {6 + d.row * 7}px"
									></span>
								{/each}
							{:else}
								{@const peak = Math.max(...strip.bars)}
								<div class="absolute inset-x-0 top-0 bottom-1.5 flex items-end gap-px">
									{#each strip.bars as n, i (i)}
										<span
											class="flex-1 rounded-t-[2px] {n > 0 ? 'bg-foreground/15' : ''}"
											style="height: {n > 0 ? Math.max(6, (n / peak) * 100) : 0}%"
										></span>
									{/each}
								</div>
							{/if}
							{#if medianX !== null}
								<!-- Runs past the track down to its label below -->
								<span
									class="absolute top-0 -bottom-1.5 w-px -translate-x-1/2 border-l border-dashed border-muted-foreground/70"
									style="left: {medianX}%"
								></span>
							{/if}
							<span
								class="absolute -top-0.5 bottom-0 w-[2px] -translate-x-1/2 rounded-full bg-foreground/80"
								style="left: {meanX}%"
							></span>
						</div>
						{#if medianX !== null}
							<div class="relative mx-1 mt-1.5 h-4 text-[11px] leading-4 font-medium">
								<span
									class="absolute top-0 whitespace-nowrap text-muted-foreground {anchor(medianX)}"
									style="left: {medianX}%">Median</span
								>
							</div>
						{/if}
						<div
							class="mx-1 flex items-center justify-between gap-3 text-[11px] leading-4 text-muted-foreground/70 tabular-nums {medianX !==
							null
								? 'mt-0.5'
								: 'mt-1.5'}"
						>
							<span><span class="sr-only">Minimum </span>{fmt(stats.min)}</span>
							<span><span class="sr-only">Maximum </span>{fmt(stats.max)}</span>
						</div>
					</div>
				{/if}

				{#if single}
					<p class="mt-3 text-sm text-muted-foreground">
						{stats.count === 1
							? 'Spread and distribution need at least two values.'
							: `All ${countLabel} are equal, so there is no spread to show.`}
					</p>
				{:else}
					<div class="mt-3 grid grid-cols-2 gap-2 @xl:grid-cols-4">
						{@render tile('Median', stats.median !== null ? fmt(stats.median) : '—')}
						{@render tile(
							'Range',
							fmt(stats.max - stats.min),
							`${fmt(stats.min)} – ${fmt(stats.max)}`
						)}
						{@render tile(
							'IQR',
							stats.q1 !== null && stats.q3 !== null ? fmt(stats.q3 - stats.q1) : '—',
							stats.q1 !== null && stats.q3 !== null
								? `${fmt(stats.q1)} – ${fmt(stats.q3)}`
								: undefined
						)}
						{@render tile('Sum', stats.sum !== null ? fmt(stats.sum) : '—')}
					</div>
				{/if}
			{/if}
		</div>
	{/if}
</WidgetCard>
