/**
 * Data: shape rows (a tool result's records) for tables and charts: group,
 * pivot, rank, filter by range, bucket by date, running totals, statistics.
 * Grouped results are `{key, value}` rows.
 */
import { defineFunction } from '@openuidev/lang-core';
import { z } from 'zod';
import {
	MAX_ITEMS,
	aggArg,
	aggregate,
	anyList,
	finiteOrNull,
	groups,
	numberList,
	read,
	toInt,
	toList,
	toNum,
	type Agg
} from './helpers.js';
import { isoDay, mondayOf, parseDate } from './date.js';

const keyValue = () =>
	z.array(z.object({ key: z.union([z.string(), z.number()]), value: z.number() }));

const AGGS = new Set<string>(['sum', 'avg', 'count', 'min', 'max']);
/** The asked aggregation, else sum of a field or a row count. */
const aggOf = (field: unknown, how: unknown): Agg =>
	typeof how === 'string' && AGGS.has(how) ? (how as Agg) : field ? 'sum' : 'count';

const finiteNumbers = (values: unknown) =>
	toList(values).filter((v): v is number => typeof v === 'number' && Number.isFinite(v));

/** Copy of each row with `field` replaced; field "" maps a list of numbers. */
function mapField(rows: unknown[], field: unknown, values: number[]): unknown[] {
	return rows.map((row, i) =>
		typeof field === 'string' && field ? { ...(row as object), [field]: values[i] } : values[i]
	);
}

export const GroupBy = defineFunction({
	name: 'GroupBy',
	description: 'row per key; agg default sum of field, or count',
	params: z.object({
		rows: anyList(),
		key: z.string(),
		field: z.string().optional(),
		agg: aggArg().optional()
	}),
	returns: keyValue(),
	fn: ({ rows, key, field, agg }) =>
		[...groups(toList(rows), key)].map(([k, members]) => ({
			key: k,
			value: aggregate(members, field, aggOf(field, agg))
		}))
});

export const Pivot = defineFunction({
	name: 'Pivot',
	description: 'row per rowKey, column per colKey',
	params: z.object({
		rows: anyList(),
		rowKey: z.string(),
		colKey: z.string(),
		field: z.string().optional(),
		agg: aggArg().optional()
	}),
	returns: z.array(z.record(z.string(), z.union([z.string(), z.number()]))),
	fn: ({ rows, rowKey, colKey, field, agg }) => {
		const list = toList(rows);
		const how = aggOf(field, agg);
		const cols = [...groups(list, colKey).keys()].map(String);
		return [...groups(list, rowKey)].map(([k, members]) => {
			const out: Record<string, string | number> = { key: k };
			for (const col of cols) out[col] = 0;
			for (const [c, cell] of groups(members, colKey)) {
				out[String(c)] = aggregate(cell, field, how);
			}
			return out;
		});
	}
});

export const Top = defineFunction({
	name: 'Top',
	description: 'n rows with the largest field ("asc": smallest)',
	params: z.object({
		rows: anyList(),
		field: z.string(),
		n: z.number(),
		direction: z.enum(['desc', 'asc']).optional()
	}),
	returns: anyList(),
	fn: ({ rows, field, n, direction }) => {
		const sign = direction === 'asc' ? 1 : -1;
		return toList(rows)
			.map((row, i) => ({ row, i, v: toNum(read(row, field)) }))
			.sort((a, b) => {
				// Rows without a number go last, in their original order.
				if (a.v === null || b.v === null) {
					return a.v === b.v ? a.i - b.i : a.v === null ? 1 : -1;
				}
				return (a.v - b.v) * sign || a.i - b.i;
			})
			.slice(0, Math.max(0, toInt(n, 0)))
			.map((r) => r.row);
	}
});

const ISO_DATE = /^\d{4}-\d{2}-\d{2}/;
const isIsoDate = (value: unknown) => typeof value === 'string' && ISO_DATE.test(value.trim());

/** Orders two values: numbers by value, dates by day, anything else as text. */
function compare(a: unknown, b: unknown): number {
	const x = toNum(a);
	const y = toNum(b);
	if (x !== null && y !== null) return x - y;
	if (
		(isIsoDate(a) || isIsoDate(b)) &&
		(isIsoDate(a) || x !== null) &&
		(isIsoDate(b) || y !== null)
	) {
		const [da, db] = [parseDate(a), parseDate(b)];
		if (da && db) return da.day - db.day;
	}
	const s = String(a);
	const t = String(b);
	return s < t ? -1 : s > t ? 1 : 0;
}

export const Between = defineFunction({
	name: 'Between',
	description: 'rows with min <= field <= max (numbers, dates or text); null: open end',
	params: z.object({
		rows: anyList(),
		field: z.string(),
		min: z.any().optional(),
		max: z.any().optional()
	}),
	returns: anyList(),
	fn: ({ rows, field, min, max }) =>
		toList(rows).filter((row) => {
			const v = read(row, field);
			if (v == null) return false;
			return (min == null || compare(v, min) >= 0) && (max == null || compare(v, max) <= 0);
		})
});

type Period = 'day' | 'week' | 'month';

function periodStart(day: number, unit: Period): number {
	if (unit === 'day') return day;
	if (unit === 'week') return mondayOf(day);
	const d = new Date(day * 86_400_000);
	return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) / 86_400_000;
}

function nextPeriod(start: number, unit: Period): number {
	if (unit === 'day') return start + 1;
	if (unit === 'week') return start + 7;
	const d = new Date(start * 86_400_000);
	return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) / 86_400_000;
}

export const Bucket = defineFunction({
	name: 'Bucket',
	description: 'rows per day/week/month of dateField, gaps filled',
	params: z.object({
		rows: anyList(),
		dateField: z.string(),
		unit: z.enum(['day', 'week', 'month']),
		field: z.string().optional(),
		agg: aggArg().optional()
	}),
	returns: keyValue(),
	fn: ({ rows, dateField, unit, field, agg }) => {
		const period: Period = unit === 'week' || unit === 'month' ? unit : 'day';
		const byPeriod = new Map<number, unknown[]>();
		for (const row of toList(rows)) {
			const raw = read(row, dateField);
			if (typeof raw !== 'string' && typeof raw !== 'number') continue;
			const parsed = parseDate(raw);
			if (!parsed) continue;
			const start = periodStart(parsed.day, period);
			const bucket = byPeriod.get(start);
			if (bucket) bucket.push(row);
			else byPeriod.set(start, [row]);
		}
		if (!byPeriod.size) return [];
		const mode = aggOf(field, agg);
		// Empty periods are 0 for sums and counts; an average or extreme of nothing is skipped.
		const fill = mode === 'sum' || mode === 'count';
		const label = (start: number) => {
			const iso = isoDay(start) ?? '';
			return period === 'month' ? iso.slice(0, 7) : iso;
		};
		const starts = [...byPeriod.keys()].sort((a, b) => a - b);
		const out: { key: string; value: number }[] = [];
		const last = starts[starts.length - 1];
		for (let s = starts[0]; s <= last && out.length < MAX_ITEMS; s = nextPeriod(s, period)) {
			const members = byPeriod.get(s);
			if (members) out.push({ key: label(s), value: aggregate(members, field, mode) });
			else if (fill) out.push({ key: label(s), value: 0 });
		}
		return out;
	}
});

export const Cumulative = defineFunction({
	name: 'Cumulative',
	description: 'field → running total; field "": numbers',
	params: z.object({ rows: anyList(), field: z.string() }),
	returns: anyList(),
	fn: ({ rows, field }) => {
		const list = toList(rows);
		let total = 0;
		return mapField(
			list,
			field,
			list.map((row) => (total += toNum(read(row, field)) ?? 0))
		);
	}
});

export const MovingAvg = defineFunction({
	name: 'MovingAvg',
	description: 'field → mean of its last window values',
	params: z.object({ rows: anyList(), field: z.string(), window: z.number() }),
	returns: anyList(),
	fn: ({ rows, field, window }) => {
		const list = toList(rows);
		const w = Math.max(1, toInt(window, 1));
		const values = list.map((row) => toNum(read(row, field)) ?? 0);
		return mapField(
			list,
			field,
			values.map((_, i) => {
				const span = values.slice(Math.max(0, i - w + 1), i + 1);
				return span.reduce((a, b) => a + b, 0) / span.length;
			})
		);
	}
});

export const Histogram = defineFunction({
	name: 'Histogram',
	description: '{key: bin start, value: count} rows',
	params: z.object({
		values: numberList(),
		bins: z.number(),
		min: z.number().optional(),
		max: z.number().optional()
	}),
	returns: z.array(z.object({ key: z.string(), value: z.number() })),
	fn: ({ values: raw, bins, min, max }) => {
		const values = finiteNumbers(raw);
		const n = toInt(bins, 0);
		if (n < 1 || n > 500) return [];
		const lo = toNum(min) ?? (values.length ? values.reduce((a, b) => Math.min(a, b)) : 0);
		let hi = toNum(max) ?? (values.length ? values.reduce((a, b) => Math.max(a, b)) : 1);
		if (hi <= lo) hi = lo + 1;
		const width = (hi - lo) / n;
		const decimals = Math.min(20, Math.max(0, 1 - Math.floor(Math.log10(width))));
		const counts = new Array<number>(n).fill(0);
		for (const v of values) {
			if (v < lo || v > hi) continue;
			counts[Math.min(n - 1, Math.floor((v - lo) / width))]++;
		}
		return counts.map((value, i) => ({
			key: String(Number((lo + i * width).toFixed(decimals))),
			value
		}));
	}
});

export const Stats = defineFunction({
	name: 'Stats',
	description: '{count, min, max, mean, median, stdev}',
	params: z.object({ values: numberList() }),
	returns: z.object({
		count: z.number(),
		min: z.number(),
		max: z.number(),
		mean: z.number(),
		median: z.number(),
		stdev: z.number()
	}),
	fn: ({ values: raw }) => {
		const values = finiteNumbers(raw);
		const count = values.length;
		if (!count) return { count: 0, min: 0, max: 0, mean: 0, median: 0, stdev: 0 };
		const sorted = [...values].sort((a, b) => a - b);
		const mean = values.reduce((a, b) => a + b, 0) / count;
		const mid = Math.floor(count / 2);
		const median = count % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
		const stdev = Math.sqrt(values.reduce((a, v) => a + (v - mean) ** 2, 0) / count);
		return {
			count,
			min: sorted[0],
			max: sorted[count - 1],
			mean: finiteOrNull(mean) ?? 0,
			median,
			stdev: finiteOrNull(stdev) ?? 0
		};
	}
});

export const dataFunctions = [
	GroupBy,
	Pivot,
	Top,
	Between,
	Bucket,
	Cumulative,
	MovingAvg,
	Histogram,
	Stats
];
