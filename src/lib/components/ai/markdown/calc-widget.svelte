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
	 * Every kind shares one quiet violet accent (icon tile, a soft corner glow, the distribution
	 * dots) and puts its answer straight on the card, with no nested boxes, so it reads first.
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

	/** Glues each binary operator to the operand after it, so a line never ends on one. */
	function wrapExpression(expr: string): string {
		return expr.replace(/ ([×÷+−^]) /g, ` $1${NBSP}`);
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
		if (n <= 15) return 'text-4xl @md:text-5xl';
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
	/** One dot column per ~13px of strip width, so dots never merge on narrow cards. */
	let stripWidth = $state(0);
	const dotCols = $derived(
		stripWidth > 0 ? Math.max(12, Math.min(48, Math.floor(stripWidth / 13))) : 36
	);
	const MAX_DOT_ROWS = 4;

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

{#snippet hero(f: Formatted, unit = '', full?: string)}
	{@const label = withUnit(
		f.sci ? `${f.sci.mantissa} times 10 to the ${f.sci.exponent}` : f.text,
		unit
	)}
	<p
		class="leading-[1.05] font-semibold tracking-tight [overflow-wrap:anywhere] text-foreground tabular-nums {heroSize(
			withUnit(f.text, unit)
		)}"
		title={full}
	>
		<span class="sr-only">{label}</span>
		<span aria-hidden="true"
			>{#if f.sci}{f.sci.mantissa}<span
					class="mx-[0.1em] text-[0.7em] font-medium text-foreground/70">×</span
				>10<sup class="ml-[0.05em] align-[0.6em] text-[0.45em] font-semibold">{f.sci.power}</sup
				>{:else}{f.text}{/if}{#if unit}{unitIsFlush(unit) ? '' : NBSP}<span
					class="font-semibold tracking-normal text-foreground/85 {unitIsFlush(unit)
						? 'ml-[0.02em] text-[0.62em]'
						: 'text-[0.55em]'}">{unit}</span
				>{/if}</span
		>
	</p>
{/snippet}

{#snippet figure(label: string, value: string, sub?: string)}
	<div class="flex min-w-0 flex-col">
		<span class="text-xs leading-4 font-medium text-muted-foreground">{label}</span>
		<span
			class="text-xl leading-7 font-semibold tracking-tight [overflow-wrap:anywhere] text-foreground tabular-nums"
			>{value}</span
		>
		{#if sub}
			<span class="text-xs leading-4 text-muted-foreground tabular-nums">{sub}</span>
		{/if}
	</div>
{/snippet}

<WidgetCard
	icon={data ? KIND_ICON[data.kind] : CalculatorIcon}
	status={data ? 'ready' : isIncomplete ? 'loading' : 'error'}
	loadingLabel="Calculating…"
	errorLabel="Could not render this result"
	skeletonClass="h-32"
	raw={code}
	{title}
	subtitle={stats ? countLabel : null}
	divided={false}
	tileClass="bg-violet-500/10 text-violet-600 dark:bg-violet-400/15 dark:text-violet-300"
	class="@container bg-radial-[140%_100%_at_0%_0%] from-violet-500/[0.10] via-transparent via-55% to-transparent dark:from-violet-400/[0.10]"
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
		<div class="flex min-w-0 flex-col px-4 pt-1 pb-4">
			{#if data.kind === 'calculate'}
				{#if data.expression}
					<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
					<p
						bind:this={exprEl}
						tabindex={exprOverflows ? 0 : undefined}
						role={exprOverflows ? 'region' : undefined}
						aria-label={exprOverflows ? 'Expression' : undefined}
						class="mb-1.5 max-h-[4.5rem] overflow-y-auto font-mono text-sm @md:max-h-24 {exprOverflows
							? '[mask-image:linear-gradient(to_bottom,black_65%,transparent)]'
							: ''} rounded-sm leading-5 [overflow-wrap:anywhere] text-foreground/80 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
					>
						<span class="sr-only">Expression: </span>{wrapExpression(
							prettyExpression(data.expression)
						)}
					</p>
				{/if}
				{@render hero(formatNumber(data.result, 12))}
			{:else if data.kind === 'convert'}
				{@const first = data.to[0]}
				{@const rest = data.to.slice(1)}
				{@const fromText =
					data.from.value !== undefined
						? withUnit(formatNumber(data.from.value, 10).text, prettyUnit(data.from.unit ?? ''))
						: (data.from.expression ?? '')}
				{#if fromText}
					<p
						class="mb-1 text-base leading-6 [overflow-wrap:anywhere] text-muted-foreground tabular-nums"
					>
						{fromText}{#if data.from.name}<span class="sr-only"> ({data.from.name})</span>{/if}
						<span aria-hidden="true">=</span>
					</p>
				{/if}
				{@render hero(
					formatNumber(first.value, 4),
					prettyUnit(first.unit),
					first.name ? `${first.value} ${first.name}` : String(first.value)
				)}
				{#if rest.length > 0}
					<div
						class="mt-3 flex min-w-0 items-baseline gap-2.5 border-t border-border/60 pt-3 text-sm leading-5"
					>
						<span class="shrink-0 text-xs leading-5 font-medium text-muted-foreground">Also</span>
						<ul
							class="flex min-w-0 flex-wrap gap-x-2 gap-y-1 font-medium text-foreground tabular-nums"
							aria-label="Other units"
						>
							{#each rest as q, i (i)}
								<li class="whitespace-nowrap" title={withUnit(String(q.value), prettyUnit(q.unit))}>
									{#if i > 0}<span class="mr-2 font-bold text-foreground/40" aria-hidden="true"
											>·</span
										>{/if}{quantityText(q, 4)}{#if q.name}<span class="sr-only">
											({q.name})</span
										>{/if}
								</li>
							{/each}
						</ul>
					</div>
				{/if}
			{:else if stats}
				{@const single = flat}
				{@const close =
					stats.median !== null && Math.abs(axis(stats.mean) - axis(stats.median)) < 5}
				<div class="flex flex-wrap items-start justify-between gap-x-8 gap-y-3">
					<div class="flex min-w-0 flex-col gap-1">
						{#if stats.count > 0}
							<span class="text-xs leading-4 font-medium text-muted-foreground"
								>{stats.count === 1 ? 'Value' : flat ? 'Every value' : 'Mean'}</span
							>
						{/if}
						<div class="flex min-w-0 flex-wrap items-baseline gap-x-2.5">
							{@render hero({ text: fmt(stats.mean) })}
							{#if stats.stdev !== null && !single}
								<span
									class="text-sm font-medium whitespace-nowrap text-foreground/70 tabular-nums"
									title="{stats.sample ? 'Sample' : 'Population'} standard deviation"
								>
									<span aria-hidden="true">±</span>
									{fmt(stats.stdev)}
									<span aria-hidden="true">std dev</span><span class="sr-only"
										>{stats.sample ? 'sample' : 'population'} standard deviation</span
									>
								</span>
							{/if}
						</div>
					</div>
					{#if !single}
						<div class="flex gap-x-8 @max-md:grid @max-md:w-full @max-md:grid-cols-2">
							{#if stats.median !== null}
								{@render figure('Median', fmt(stats.median))}
							{/if}
							{@render figure('Range', fmt(stats.max - stats.min))}
						</div>
					{/if}
				</div>

				<!-- Distribution: every value (or a histogram) on one axis. The mean is labelled
				     above the track and the median below it, each right at its own tick; when they
				     sit within ~5% of the range they share one "Mean ≈ median" label. -->
				{#if strip && !single}
					{@const meanX = axis(stats.mean)}
					{@const medianX = stats.median !== null && !close ? axis(stats.median) : null}
					<div class="mt-5" aria-hidden="true">
						<div class="relative mx-1 mb-1 h-4 text-xs leading-4 font-medium">
							<span
								class="absolute top-0 whitespace-nowrap text-foreground/80 {anchor(meanX)}"
								style="left: {meanX}%">{close ? 'Mean ≈ median' : 'Mean'}</span
							>
						</div>
						<!-- Dot strips are only as tall as their tallest stack; histograms get a fixed 56px. -->
						<div
							class="relative mx-1"
							style="height: {strip.mode === 'dots' ? Math.max(40, 18 + strip.rows * 12) : 56}px"
							bind:clientWidth={stripWidth}
						>
							<!-- Track the dots sit on, with min/max ticks at its ends -->
							<div class="absolute inset-x-0 bottom-0 h-1 rounded-full bg-foreground/[0.08]"></div>
							<span class="absolute -bottom-1 left-0 h-3 w-px bg-foreground/30"></span>
							<span class="absolute right-0 -bottom-1 h-3 w-px bg-foreground/30"></span>
							{#if strip.mode === 'dots'}
								{#each strip.dots as d, i (i)}
									<span
										class="absolute size-2.5 -translate-x-1/2 rounded-full bg-violet-600/70 dark:bg-violet-300/70"
										style="left: {d.x}%; bottom: {7 + d.row * 12}px"
									></span>
								{/each}
							{:else}
								{@const peak = Math.max(...strip.bars)}
								<div class="absolute inset-x-0 top-0 bottom-1.5 flex items-end gap-px">
									{#each strip.bars as n, i (i)}
										<span
											class="flex-1 rounded-t-[2px] {n > 0
												? 'bg-violet-600/55 dark:bg-violet-300/65'
												: ''}"
											style="height: {n > 0 ? Math.max(6, (n / peak) * 100) : 0}%"
										></span>
									{/each}
								</div>
							{/if}
							{#if medianX !== null}
								<!-- Runs past the track down to its label below -->
								<span
									class="absolute top-0 -bottom-1.5 w-[2px] -translate-x-1/2 bg-[repeating-linear-gradient(to_bottom,currentColor_0_2px,transparent_2px_4px)] text-foreground/40"
									style="left: {medianX}%"
								></span>
							{/if}
							<span
								class="absolute -top-0.5 bottom-0 w-[2px] -translate-x-1/2 rounded-full bg-foreground"
								style="left: {meanX}%"
							></span>
						</div>
						{#if medianX !== null}
							<div class="relative mx-1 mt-1.5 h-4 text-xs leading-4 font-medium">
								<span
									class="absolute top-0 whitespace-nowrap text-muted-foreground {anchor(medianX)}"
									style="left: {medianX}%">Median</span
								>
							</div>
						{/if}
						<div
							class="mx-1 flex items-center justify-between gap-3 text-xs leading-4 text-muted-foreground tabular-nums {medianX !==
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
					<p class="mt-1 text-sm text-muted-foreground">
						{stats.count === 1
							? 'Spread needs at least two values.'
							: `All ${countLabel} are equal, so there is no spread to show.`}
					</p>
				{:else if (stats.q1 !== null && stats.q3 !== null) || stats.sum !== null}
					<dl
						class="mt-4 flex flex-wrap gap-x-6 gap-y-1 border-t border-border/60 pt-3 text-sm text-muted-foreground tabular-nums"
					>
						{#if stats.q1 !== null && stats.q3 !== null}
							<div class="flex gap-1.5">
								<dt>IQR</dt>
								<dd>
									<span class="font-medium text-foreground">{fmt(stats.q3 - stats.q1)}</span>
									({fmt(stats.q1)} – {fmt(stats.q3)})
								</dd>
							</div>
						{/if}
						{#if stats.sum !== null}
							<div class="flex gap-1.5">
								<dt>Sum</dt>
								<dd class="font-medium text-foreground">{fmt(stats.sum)}</dd>
							</div>
						{/if}
					</dl>
				{/if}
			{/if}
		</div>
	{/if}
</WidgetCard>
