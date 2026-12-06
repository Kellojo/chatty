<script lang="ts">
	import ArrowDownRightIcon from '@lucide/svelte/icons/arrow-down-right';
	import ArrowUpRightIcon from '@lucide/svelte/icons/arrow-up-right';
	import {
		AreaChart,
		BarChart,
		LineChart,
		PieChart,
		Area,
		LinearGradient,
		Points
	} from 'layerchart';
	import * as Chart from '$lib/components/ui/chart/index.js';
	import type { ChartConfig } from '$lib/components/ui/chart/index.js';
	import type { ChartPayload } from './chart-payload.js';
	import { niceScale, zoomsIn } from './chart-scale.js';
	import {
		chartHeadline,
		chartRows,
		chartSummary,
		chartTotal,
		lastDefined,
		valueAt,
		type ChartValue
	} from './chart-data.js';

	// The chart itself, split out of chart-widget so layerchart loads only when
	// a chart actually renders.
	let { data }: { data: ChartPayload } = $props();

	// A chart-local palette (defined in the <style> below), not the app's --chart-N tokens:
	// the same six hues in both themes, ordered so neighbours stay apart for colour-blind
	// readers, and no red, which reads as an error on a neutral category.
	const COLORS = [1, 2, 3, 4, 5, 6].map((n) => `var(--cw-${n})`);
	const OTHER = 'var(--cw-other)';
	const color = (i: number) => COLORS[i % COLORS.length];

	const fmt = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
	const compact = new Intl.NumberFormat(undefined, {
		notation: 'compact',
		maximumFractionDigits: 1
	});
	const pct = new Intl.NumberFormat(undefined, { style: 'percent', maximumFractionDigits: 1 });
	const signedPct = new Intl.NumberFormat(undefined, {
		style: 'percent',
		maximumFractionDigits: 1,
		signDisplay: 'exceptZero'
	});
	// Big numbers stay short where space is tight (the headline, the donut hole).
	const short = (v: number) => (Math.abs(v) >= 100_000 ? compact : fmt).format(v);

	// Rows keyed by position, not label: repeated labels (two weeks of "Mon"…"Sun") would
	// otherwise share one band. Missing values are null, so lines break instead of diving to 0.
	const rows = $derived(chartRows(data));

	const series = $derived(
		data.datasets.map((ds, i) => ({
			key: `ds${i}`,
			label: ds.label ?? `Series ${i + 1}`,
			color: color(i),
			last: lastDefined(data.labels.map((_, j) => valueAt(ds.data, j))),
			// Points with a gap on either side: marked, so a broken line visibly stops there.
			edges: data.labels
				.map((_, j) => j)
				.filter(
					(j) =>
						valueAt(ds.data, j) !== null &&
						((j > 0 && valueAt(ds.data, j - 1) === null) ||
							(j < data.labels.length - 1 && valueAt(ds.data, j + 1) === null))
				)
		}))
	);

	const chartConfig = $derived(
		Object.fromEntries(
			series.map((s) => [s.key, { label: s.label, color: s.color }])
		) as ChartConfig
	);

	const headline = $derived(chartHeadline(data));
	// The label the legend's values belong to: the newest point any series has.
	const lastIndex = $derived(Math.max(0, ...series.map((s) => s.last)));
	const summary = $derived(chartSummary(data, (v) => fmt.format(v)));

	// ── Pie: biggest slice first; past six slices the rest fold into one grey "Other". ──
	const MAX_SLICES = 6;
	const pieAll = $derived.by(() => {
		if (data.type !== 'pie') return [];
		const ds = data.datasets[0];
		return data.labels
			.map((label, i) => ({ key: `p${i}`, label, value: Math.max(0, valueAt(ds.data, i) ?? 0) }))
			.sort((a, b) => b.value - a.value);
	});
	const pieRows = $derived.by(() => {
		const shown = pieAll.length > MAX_SLICES ? pieAll.slice(0, MAX_SLICES - 1) : pieAll;
		const rest = pieAll.slice(shown.length);
		const out = shown.map((r, i) => ({ ...r, color: color(i) }));
		if (rest.length > 0) {
			out.push({
				key: 'other',
				label: `Other (${rest.length})`,
				value: chartTotal(rest.map((r) => r.value)),
				color: OTHER
			});
		}
		return out;
	});
	const pieConfig = $derived(
		Object.fromEntries(
			pieRows.map((r) => [r.key, { label: r.label, color: r.color }])
		) as ChartConfig
	);
	const pieTotal = $derived(chartTotal(pieRows.map((r) => r.value)));
	const pieMax = $derived(Math.max(0, ...pieRows.map((r) => r.value)));

	// ── Value axis: a rounded domain whose top is always a labelled tick ──
	const plotted = $derived(
		rows.flatMap((r) => series.map((s) => r[s.key] as ChartValue)).filter((v) => v !== null)
	);
	// Bars and areas measure from zero; a line over a narrow band (80-83 kg) zooms in on it.
	const zoomed = $derived(data.type === 'line' && zoomsIn(plotted));
	const yScale = $derived(niceScale(plotted, 4, !zoomed));
	const maxAbs = $derived(Math.max(...yScale.ticks.map((t) => Math.abs(t))));
	// "280K" instead of "280,000" once values reach the thousands, so labels stay short.
	const yFormat = $derived(maxAbs >= 1000 ? compact : fmt);
	const formatY = (v: number) => yFormat.format(v);
	// Room on the left for the widest tick label (11px type) plus a small gap.
	const yLabelWidth = $derived(
		Math.ceil(Math.max(0, ...yScale.ticks.map((t) => formatY(t).length)) * 6.5 + 8)
	);
	const padding = $derived({ top: 12, right: 6, left: Math.max(18, yLabelWidth), bottom: 20 });
	const yAxis = $derived({
		yAxis: { ticks: yScale.ticks, format: formatY },
		grid: { yTicks: yScale.ticks }
	});

	// ── Category axis layout, from the chart's measured width ──
	let width = $state(0);
	// Room for the bars or points: the card's padding and the value axis' labels taken off.
	const plotWidth = $derived(Math.max(0, width - 32 - padding.left - padding.right));
	// A label needs about its text's width (11px type) plus a gap to stay apart from its neighbours.
	const labelSlot = $derived(
		Math.max(28, Math.max(0, ...data.labels.map((l) => String(l).length)) * 6 + 14)
	);
	// Every label while they fit; otherwise every 2nd, 3rd … one, so "Day1Day2Day3" never runs together.
	// Counted back from the last one, so the newest label ("Today") always shows.
	const xTicks = $derived.by(() => {
		const n = data.labels.length;
		if (plotWidth <= 0 || n * labelSlot <= plotWidth) return undefined;
		const step = Math.ceil(n / Math.max(2, Math.floor(plotWidth / labelSlot)));
		return Array.from({ length: n }, (_, i) => i)
			.filter((i) => (n - 1 - i) % step === 0)
			.map(String);
	});
	const labelAt = (x: unknown) => String(data.labels[Number(x)] ?? x);
	const xAxis = $derived({
		xAxis: xTicks === undefined ? { format: labelAt } : { ticks: xTicks, format: labelAt }
	});

	// Lines and areas sit on a linear index scale, a fixed inset from either edge, so five
	// points don't float in the middle of wide bands while fourteen hug the frame.
	const POINT_INSET = 22;
	const lineRows = $derived(rows.map((r, i) => ({ ...r, i })));
	const lineX = $derived({
		x: 'i',
		xDomain: [0, Math.max(1, data.labels.length - 1)] as [number, number],
		xPadding: [POINT_INSET, POINT_INSET] as [number, number]
	});
	const lineXAxis = $derived({
		xAxis: {
			ticks: (xTicks ?? data.labels.map((_, i) => String(i))).map(Number),
			format: labelAt
		}
	});

	// A category's bars fill about 60% of its slot, each bar at most 32px wide; the band's
	// padding (split evenly either side) takes up the rest, so groups stay centred.
	const MAX_BAR = $derived(data.datasets.length > 1 ? 36 : 48);
	const BAR_FILL = 0.6;
	const groupPadding = $derived(data.datasets.length > 1 ? 0.15 : 0);
	const bandPadding = $derived.by(() => {
		const n = data.labels.length;
		if (plotWidth <= 0 || n === 0) return 1 - BAR_FILL;
		const k = data.datasets.length;
		// Group width at which each of the k bars is exactly MAX_BAR wide.
		const capped = (MAX_BAR * (k + groupPadding)) / (1 - groupPadding);
		const group = Math.min((plotWidth / n) * BAR_FILL, capped);
		// The band scale pads inside and at both ends, so its bands are W(1 - p) / (n + p)
		// wide; solved for p, that gives bands exactly `group` wide.
		const p = (plotWidth - group * n) / (plotWidth + group);
		return Math.min(0.9, Math.max(1 - BAR_FILL, p));
	});

	// A lone series is loud as a block of solid bars; a touch of transparency calms it.
	const barOpacity = $derived(data.datasets.length > 1 ? 1 : 0.88);

	// One height for the cartesian charts: compact for a handful of points, a little taller for many.
	const heightClass = $derived(data.labels.length > 16 ? 'h-60' : 'h-52');

	// A line with one series gets a soft fill under it, unless gaps would cut the fill into
	// hard-edged blocks or the axis is zoomed in (a fill implies it measures from zero); an
	// area chart a stronger one. Opacities per theme in the <style>.
	const gradientTop = $derived(
		data.type === 'area' ? 'var(--cw-fill-area)' : 'var(--cw-fill-line)'
	);
	const filled = $derived(
		data.type === 'area' ||
			(data.datasets.length === 1 &&
				!zoomed &&
				series[0].last >= 0 &&
				!rows.some((r) => r.ds0 === null))
	);
</script>

<!-- The marker on each series' newest point, and smaller ones where a gap cuts the line. -->
{#snippet endPoints()}
	{#each series as s (s.key)}
		{#if s.edges.length > 0}
			<Points
				seriesKey={s.key}
				data={s.edges.filter((j) => j !== s.last).map((j) => lineRows[j])}
				r={2.5}
				fill={s.color}
				stroke="var(--card)"
				strokeWidth={1.5}
			/>
		{/if}
		{#if s.last >= 0}
			<Points
				seriesKey={s.key}
				data={[lineRows[s.last]]}
				r={3.5}
				fill={s.color}
				stroke="var(--card)"
				strokeWidth={2}
			/>
		{/if}
	{/each}
{/snippet}

{#snippet tooltip()}
	<Chart.Tooltip labelFormatter={labelAt} />
{/snippet}

<!-- In an OpenUI Card the card's own padding closes it off below, and its header (if any) sits close. -->
<div
	class="chart-palette @container px-4 pt-3 pb-3 in-data-openui-card:pt-1 in-data-openui-card:pb-0"
	bind:clientWidth={width}
>
	{#if headline}
		<div class="mb-2 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
			<span class="text-2xl leading-tight font-semibold tracking-tight tabular-nums"
				>{short(headline.value)}</span
			>
			<span class="text-xs text-muted-foreground">{headline.caption}</span>
			{#if headline.change}
				{@const Arrow = headline.change.ratio < 0 ? ArrowDownRightIcon : ArrowUpRightIcon}
				<span class="text-xs text-muted-foreground tabular-nums">
					<span class="font-medium text-foreground"
						>{#if headline.change.ratio !== 0}<Arrow
								class="mr-0.5 inline size-3.5 align-[-3px]"
								aria-hidden="true"
							/>{/if}{signedPct.format(headline.change.ratio)}</span
					>
					since {headline.change.since}
				</span>
			{/if}
		</div>
	{/if}

	{#if data.type !== 'pie' && series.length > 1}
		<!-- Above the plot, where the eye starts; each series with its newest value, as short as the axis labels. -->
		<ul class="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs" aria-hidden="true">
			<!-- What the values are: the newest label, leading so it never wraps off on its own. -->
			{#if data.labels.length > 1}
				<li class="border-r pr-3 font-medium text-muted-foreground">{data.labels[lastIndex]}</li>
			{/if}
			{#each series as s (s.key)}
				<li class="flex items-center gap-1.5">
					<span class="size-2.5 shrink-0 rounded-[3px]" style:background={s.color}></span>
					<span class="text-muted-foreground">{s.label}</span>
					{#if s.last === lastIndex}
						<span class="font-medium tabular-nums">{formatY(rows[s.last][s.key] as number)}</span>
					{/if}
				</li>
			{/each}
		</ul>
	{/if}

	{#if data.type === 'pie'}
		<div
			class="flex flex-col items-center gap-4 py-1 @md:flex-row @md:justify-center @md:gap-10"
			role="img"
			aria-label={summary}
		>
			<div class="relative size-40 shrink-0">
				<Chart.Container config={pieConfig} class="aspect-auto size-40">
					<PieChart
						data={pieRows}
						key="key"
						label="label"
						value="value"
						c="color"
						innerRadius={-22}
						cornerRadius={3}
						padAngle={0.015}
						{tooltip}
					/>
				</Chart.Container>
				<!-- The whole the slices are shares of, in the hole. -->
				<div class="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
					<span class="text-xl leading-tight font-semibold tracking-tight tabular-nums"
						>{short(pieTotal)}</span
					>
					<span class="text-[11px] text-muted-foreground">Total</span>
				</div>
			</div>
			<!-- Values stay readable without hovering (touch), unlike the tooltip. -->
			<ul class="flex w-full max-w-80 min-w-0 flex-col gap-2 text-xs" aria-hidden="true">
				{#each pieRows as r (r.key)}
					<li class="flex min-w-0 flex-col gap-1">
						<div class="flex min-w-0 items-center gap-2">
							<span class="size-2.5 shrink-0 rounded-[3px]" style:background={r.color}></span>
							<span class="min-w-0 flex-1 truncate text-muted-foreground">{r.label}</span>
							<span class="font-medium tabular-nums">{fmt.format(r.value)}</span>
							{#if pieTotal > 0}
								<span class="w-11 text-right text-muted-foreground tabular-nums"
									>{pct.format(r.value / pieTotal)}</span
								>
							{/if}
						</div>
						{#if pieRows.length > 4 && pieMax > 0}
							<div class="ml-4.5 h-1 overflow-hidden rounded-full bg-muted dark:bg-foreground/10">
								<div
									class="h-full rounded-full"
									style:background={r.color}
									style:width="{(r.value / pieMax) * 100}%"
								></div>
							</div>
						{/if}
					</li>
				{/each}
			</ul>
		</div>
	{:else}
		<div role="img" aria-label={summary}>
			<Chart.Container
				config={chartConfig}
				class="aspect-auto {heightClass} w-full [&_.lc-axis-tick-label]:text-[11px]! [&_.lc-grid-y-rule]:stroke-border/60! dark:[&_.lc-grid-y-rule]:stroke-border!"
			>
				{#if data.type === 'bar'}
					<BarChart
						data={rows}
						x="x"
						{series}
						seriesLayout="group"
						{bandPadding}
						{groupPadding}
						{padding}
						yDomain={yScale.domain}
						yNice={false}
						props={{
							bars: { radius: 4, rounded: 'edge', strokeWidth: 0, fillOpacity: barOpacity },
							...xAxis,
							...yAxis
						}}
						{tooltip}
					/>
				{:else if filled}
					<AreaChart
						data={lineRows}
						{...lineX}
						{series}
						{padding}
						yDomain={yScale.domain}
						yNice={false}
						props={{ ...lineXAxis, ...yAxis }}
						{tooltip}
						aboveMarks={endPoints}
					>
						{#snippet marks()}
							{#each series as s (s.key)}
								<LinearGradient vertical>
									{#snippet stopsContent()}
										<stop offset="0%" style:stop-color={s.color} style:stop-opacity={gradientTop} />
										<stop offset="100%" style:stop-color={s.color} stop-opacity="0" />
									{/snippet}
									{#snippet children({ gradient })}
										<Area
											seriesKey={s.key}
											fill={gradient}
											line={{ strokeWidth: 2, stroke: s.color }}
										/>
									{/snippet}
								</LinearGradient>
							{/each}
						{/snippet}
					</AreaChart>
				{:else}
					<LineChart
						data={lineRows}
						{...lineX}
						{series}
						{padding}
						yDomain={yScale.domain}
						yNice={false}
						props={{ spline: { strokeWidth: 2 }, ...lineXAxis, ...yAxis }}
						{tooltip}
						aboveMarks={endPoints}
					/>
				{/if}
			</Chart.Container>
		</div>
	{/if}

	<!-- The numbers behind the picture, for screen readers. -->
	<table class="sr-only">
		<caption>{data.title ?? summary}</caption>
		<thead>
			<tr>
				<th scope="col">Label</th>
				{#each data.datasets as ds, i (i)}
					<th scope="col">{ds.label ?? (data.type === 'pie' ? 'Value' : `Series ${i + 1}`)}</th>
				{/each}
			</tr>
		</thead>
		<tbody>
			{#each rows as row (row.x)}
				<tr>
					<th scope="row">{row.label}</th>
					{#each series as s (s.key)}
						<td>{row[s.key] === null ? '—' : fmt.format(row[s.key] as number)}</td>
					{/each}
				</tr>
			{/each}
		</tbody>
	</table>
</div>

<style>
	/* Same hues in both themes, stepped for each surface; slot order keeps neighbours apart for
	   colour-blind readers. Blue, aqua, amber, violet, pink, green. */
	.chart-palette {
		--cw-1: #257de0;
		--cw-2: #00a383;
		--cw-3: #c98800;
		--cw-4: #6a4ce2;
		--cw-5: #e0679a;
		--cw-6: #008a17;
		--cw-other: oklch(0.7 0.005 60);
		--cw-fill-line: 0.16;
		--cw-fill-area: 0.32;
	}
	:global(.dark) .chart-palette {
		--cw-1: #338ced;
		--cw-2: #00a888;
		--cw-3: #d28e05;
		--cw-4: #9887ef;
		--cw-5: #e24d8b;
		--cw-6: #0aac23;
		--cw-other: oklch(0.62 0.005 60);
		--cw-fill-line: 0.24;
		--cw-fill-area: 0.4;
	}
</style>
