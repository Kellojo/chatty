<script lang="ts">
	import { BarChart, LineChart, AreaChart, PieChart } from 'layerchart';
	import * as Chart from '$lib/components/ui/chart/index.js';
	import type { ChartConfig } from '$lib/components/ui/chart/index.js';
	import type { ChartPayload } from './chart-payload.js';
	import { niceScale } from './chart-scale.js';

	// The chart itself, split out of chart-widget so layerchart loads only when
	// a chart actually renders.
	let { data }: { data: ChartPayload } = $props();

	const CHART_COLORS = [
		'var(--chart-1)',
		'var(--chart-2)',
		'var(--chart-3)',
		'var(--chart-4)',
		'var(--chart-5)'
	];

	// Transform labels + datasets into LayerChart's row shape:
	// [{ x: '0', label: 'Jan', ds0: 10, ds1: 5 }, ...]
	// The category axis is keyed by position, not by label: repeated labels (two weeks of
	// "Mon"…"Sun") would otherwise share one band and draw their bars on top of each other.
	const rows = $derived.by(() => {
		return data.labels.map((label, i) => {
			const row: Record<string, string | number> = { x: String(i), label };
			for (let d = 0; d < data.datasets.length; d++) {
				row[`ds${d}`] = data.datasets[d].data[i] ?? 0;
			}
			return row;
		});
	});

	const series = $derived.by(() => {
		return data.datasets.map((ds, i) => ({
			key: `ds${i}`,
			label: ds.label ?? `Series ${i + 1}`,
			color: CHART_COLORS[i % CHART_COLORS.length]
		}));
	});

	const chartConfig = $derived.by(() => {
		const cfg: ChartConfig = {};
		for (const s of series) {
			cfg[s.key] = { label: s.label, color: s.color };
		}
		return cfg;
	});

	// Pie uses a single dataset, one slice per label
	const pieRows = $derived.by(() => {
		if (data.type !== 'pie') return [];
		const ds = data.datasets[0];
		return data.labels.map((label, i) => ({
			key: label,
			label,
			value: ds.data[i] ?? 0,
			color: CHART_COLORS[i % CHART_COLORS.length]
		}));
	});

	const pieConfig = $derived.by(() => {
		const cfg: ChartConfig = {};
		for (const r of pieRows) {
			cfg[r.key] = { label: r.label, color: r.color };
		}
		return cfg;
	});

	const pieTotal = $derived(pieRows.reduce((sum, r) => sum + r.value, 0));
	const fmt = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
	const pct = new Intl.NumberFormat(undefined, { style: 'percent', maximumFractionDigits: 1 });

	// The pie legend: as many columns as fit (each about its longest entry wide, 12px type),
	// then spread evenly over the rows it needs, so five entries sit 3 + 2, never 4 + 1.
	const legendCols = $derived.by(() => {
		const n = pieRows.length;
		if (n === 0) return 1;
		const longest = Math.max(
			...pieRows.map(
				(r) =>
					`${r.label} ${fmt.format(r.value)} ${pieTotal > 0 ? pct.format(r.value / pieTotal) : ''}`
						.length
			)
		);
		const slot = longest * 6.5 + 18 + 16;
		const fit = width > 0 ? Math.max(1, Math.floor((width - 32 + 16) / slot)) : n;
		const rows = Math.ceil(n / Math.min(n, fit, 4));
		return Math.ceil(n / rows);
	});

	const showLegend = $derived(data.type === 'pie' ? pieRows.length > 1 : data.datasets.length > 1);

	// ── Value axis: a rounded domain whose top is always a labelled tick ──
	const yScale = $derived(niceScale(data.datasets.flatMap((ds) => ds.data)));
	const maxAbs = $derived(Math.max(...yScale.ticks.map((t) => Math.abs(t))));
	// "280K" instead of "280,000" once values reach the thousands, so labels stay short.
	const yFormat = $derived(
		new Intl.NumberFormat(
			undefined,
			maxAbs >= 1000
				? { notation: 'compact', maximumFractionDigits: 1 }
				: { maximumFractionDigits: 2 }
		)
	);
	const formatY = (v: number) => yFormat.format(v);
	// Room on the left for the widest tick label (12px type) plus a small gap.
	const yLabelWidth = $derived(
		Math.ceil(Math.max(0, ...yScale.ticks.map((t) => formatY(t).length)) * 7 + 10)
	);
	const padding = $derived({
		top: 8,
		right: 4,
		left: Math.max(20, yLabelWidth),
		bottom: 20 + (showLegend ? 32 : 0)
	});
	const yAxis = $derived({
		yAxis: { ticks: yScale.ticks, format: formatY },
		grid: { yTicks: yScale.ticks }
	});

	// ── Category axis layout, from the chart's measured width ──
	let width = $state(0);
	// Room for the bars or points: the card's padding and the value axis' labels taken off.
	const plotWidth = $derived(Math.max(0, width - 32 - padding.left - padding.right));
	// A label needs about its text's width (12px type) plus a gap to stay apart from its neighbours.
	const labelSlot = $derived(
		Math.max(28, Math.max(0, ...data.labels.map((l) => String(l).length)) * 6.5 + 14)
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

	// A category's bars fill about 60% of its slot, each bar at most 32px wide; the band's
	// padding (split evenly either side) takes up the rest, so groups stay centred.
	const MAX_BAR = 32;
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

	// A lone series in --chart-1 is loud as a block of solid bars; a touch of transparency calms it.
	const barOpacity = $derived(data.datasets.length > 1 ? 1 : 0.88);

	// One height for the cartesian charts: compact for a handful of points, a little taller for many.
	const heightClass = $derived(data.labels.length > 16 ? 'h-64' : 'h-55');
</script>

<!-- In an OpenUI Card the card's own padding closes it off below, and its header (if any) sits close. -->
<div
	class="px-4 pt-4 pb-3 in-data-openui-card:pt-1 in-data-openui-card:pb-0 [&_.lc-legend-swatch-label]:text-muted-foreground"
	bind:clientWidth={width}
>
	{#if data.type === 'pie'}
		<Chart.Container config={pieConfig} class="aspect-auto h-52 w-full">
			<PieChart
				data={pieRows}
				key="key"
				label="label"
				value="value"
				c="color"
				innerRadius={-28}
				cornerRadius={4}
				padAngle={0.01}
			>
				{#snippet tooltip()}
					<Chart.Tooltip />
				{/snippet}
			</PieChart>
		</Chart.Container>
		<!-- Values stay readable without hovering (touch), unlike the tooltip. -->
		<ul
			class="mx-auto mt-3 grid w-fit max-w-full gap-x-4 gap-y-1.5 text-xs"
			style:grid-template-columns="repeat({legendCols}, auto)"
		>
			{#each pieRows as r (r.key)}
				<li class="flex min-w-0 items-center gap-1.5 whitespace-nowrap">
					<span class="size-2.5 shrink-0 rounded-[3px]" style="background: {r.color}"></span>
					<span class="text-muted-foreground">{r.label}</span>
					<span class="font-medium tabular-nums">{fmt.format(r.value)}</span>
					{#if pieTotal > 0}
						<span class="text-muted-foreground tabular-nums">{pct.format(r.value / pieTotal)}</span>
					{/if}
				</li>
			{/each}
		</ul>
	{:else if data.type === 'bar'}
		<Chart.Container config={chartConfig} class="aspect-auto {heightClass} w-full">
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
				legend={showLegend}
				props={{
					bars: { radius: 4, rounded: 'edge', strokeWidth: 0, fillOpacity: barOpacity },
					...xAxis,
					...yAxis
				}}
			>
				{#snippet tooltip()}
					<Chart.Tooltip labelFormatter={labelAt} />
				{/snippet}
			</BarChart>
		</Chart.Container>
	{:else if data.type === 'line'}
		<Chart.Container config={chartConfig} class="aspect-auto {heightClass} w-full">
			<LineChart
				data={rows}
				x="x"
				{series}
				{padding}
				yDomain={yScale.domain}
				yNice={false}
				legend={showLegend}
				points={rows.length <= 12}
				props={{ spline: { strokeWidth: 2 }, ...xAxis, ...yAxis }}
			>
				{#snippet tooltip()}
					<Chart.Tooltip labelFormatter={labelAt} />
				{/snippet}
			</LineChart>
		</Chart.Container>
	{:else}
		<Chart.Container config={chartConfig} class="aspect-auto {heightClass} w-full">
			<AreaChart
				data={rows}
				x="x"
				{series}
				{padding}
				yDomain={yScale.domain}
				yNice={false}
				legend={showLegend}
				props={{ area: { fillOpacity: 0.25, line: { strokeWidth: 2 } }, ...xAxis, ...yAxis }}
			>
				{#snippet tooltip()}
					<Chart.Tooltip labelFormatter={labelAt} />
				{/snippet}
			</AreaChart>
		</Chart.Container>
	{/if}
</div>
