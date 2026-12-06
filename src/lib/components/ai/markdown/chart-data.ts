// Pure data helpers for the chart widget: missing values, the headline number and the
// text summary screen readers get. Kept out of the Svelte files so they're unit-testable.
import type { ChartPayload } from './chart-payload.js';

/** A plotted value: a finite number, or null where the data has a gap. */
export type ChartValue = number | null;

/**
 * The value at `i`, or null when it's missing, null or not a finite number. Lines break
 * at a null instead of dropping to a made-up zero.
 */
export function valueAt(data: readonly unknown[], i: number): ChartValue {
	const v = data[i];
	return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

/** One row per label: `{ x: '0', label: 'Jan', ds0: 10, ds1: null }`. */
export function chartRows(data: ChartPayload): Record<string, string | ChartValue>[] {
	return data.labels.map((label, i) => {
		const row: Record<string, string | ChartValue> = { x: String(i), label };
		data.datasets.forEach((ds, d) => {
			row[`ds${d}`] = valueAt(ds.data, i);
		});
		return row;
	});
}

/** The last index whose value is present, or -1. */
export function lastDefined(values: readonly ChartValue[]): number {
	for (let i = values.length - 1; i >= 0; i--) if (values[i] !== null) return i;
	return -1;
}

export type ChartHeadline = {
	value: number;
	/** What the number is, e.g. "Fri" or "Highest · Wed". */
	caption: string;
	/** Relative change from the first value to the latest, when it can be computed. */
	change?: { ratio: number; since: string };
};

/**
 * The one number worth reading first, for a single series: the latest value of a line or
 * area (with its change since the first point), or the highest bar. Pies show their total
 * in the hole instead, and several series have no single takeaway.
 */
export function chartHeadline(data: ChartPayload): ChartHeadline | null {
	if (data.type === 'pie' || data.datasets.length !== 1) return null;
	const values = data.labels.map((_, i) => valueAt(data.datasets[0].data, i));
	const last = lastDefined(values);
	if (last < 0) return null;
	if (data.type === 'bar') {
		// One bar is its own headline.
		if (values.filter((v) => v !== null).length < 2) return null;
		let top = last;
		values.forEach((v, i) => {
			if (v !== null && v > (values[top] as number)) top = i;
		});
		return { value: values[top] as number, caption: `Highest · ${data.labels[top]}` };
	}
	const first = values.findIndex((v) => v !== null);
	const from = values[first] as number;
	const to = values[last] as number;
	const change =
		first < last && from !== 0
			? { ratio: (to - from) / Math.abs(from), since: data.labels[first] }
			: undefined;
	return { value: to, caption: String(data.labels[last]), change };
}

/** The sum of the present values, for a pie's centre. */
export function chartTotal(values: readonly ChartValue[]): number {
	return values.reduce<number>((sum, v) => sum + (v ?? 0), 0);
}

/** A one-line description for `aria-label`: the kind of chart, its series, range and gaps. */
export function chartSummary(data: ChartPayload, format: (v: number) => string): string {
	const kind = { bar: 'Bar chart', line: 'Line chart', area: 'Area chart', pie: 'Pie chart' }[
		data.type
	];
	const name = data.title ? `${kind}: ${data.title}` : kind;
	const n = data.labels.length;
	if (data.type === 'pie') {
		const values = data.labels.map((_, i) => valueAt(data.datasets[0]?.data ?? [], i));
		return `${name}. ${n} slices, total ${format(chartTotal(values))}.`;
	}
	const range = n > 1 ? `, ${data.labels[0]} to ${data.labels[n - 1]}` : '';
	const series = data.datasets.map((ds, i) => ds.label ?? `Series ${i + 1}`).join(', ');
	const missing = data.datasets.reduce(
		(sum, ds) => sum + data.labels.filter((_, i) => valueAt(ds.data, i) === null).length,
		0
	);
	const gaps = missing > 0 ? ` ${missing} ${missing === 1 ? 'value' : 'values'} missing.` : '';
	return `${name}. ${data.datasets.length > 1 ? `Series: ${series}` : series}${range}.${gaps}`;
}
