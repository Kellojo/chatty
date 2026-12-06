import { describe, expect, it } from 'vitest';
import {
	Between,
	Bucket,
	Cumulative,
	GroupBy,
	Histogram,
	MovingAvg,
	Pivot,
	Stats,
	Top
} from './data.js';
import { call } from './test-utils.js';

const sales = [
	{ region: 'North', product: 'A', amount: 10, date: '2026-01-05' },
	{ region: 'South', product: 'A', amount: 5, date: '2026-01-06' },
	{ region: 'North', product: 'B', amount: '7', date: '2026-01-20' },
	{ region: '', product: 'B', amount: 'n/a', date: 'never' }
];

describe('data functions', () => {
	it('GroupBy aggregates per key in first-seen order', () => {
		expect(call(GroupBy, { rows: sales, key: 'region', field: 'amount' })).toEqual([
			{ key: 'North', value: 17 },
			{ key: 'South', value: 5 },
			{ key: 'Unknown', value: 0 }
		]);
		expect(call(GroupBy, { rows: sales, key: 'product' })).toEqual([
			{ key: 'A', value: 2 },
			{ key: 'B', value: 2 }
		]);
		expect(call(GroupBy, { rows: sales, key: 'region', field: 'amount', agg: 'max' })).toEqual([
			{ key: 'North', value: 10 },
			{ key: 'South', value: 5 },
			{ key: 'Unknown', value: 0 }
		]);
		expect(call(GroupBy, { rows: null, key: 'x' })).toEqual([]);
	});

	it('Pivot makes a column per colKey value', () => {
		expect(
			call(Pivot, { rows: sales.slice(0, 3), rowKey: 'region', colKey: 'product', field: 'amount' })
		).toEqual([
			{ key: 'North', A: 10, B: 7 },
			{ key: 'South', A: 5, B: 0 }
		]);
		expect(call(Pivot, { rows: 'x', rowKey: 'a', colKey: 'b' })).toEqual([]);
	});

	it('Top ranks by field, rows without a number last', () => {
		const top = call(Top, { rows: sales, field: 'amount', n: 2 }) as typeof sales;
		expect(top.map((r) => r.amount)).toEqual([10, '7']);
		const bottom = call(Top, { rows: sales, field: 'amount', n: 10, direction: 'asc' });
		expect((bottom as typeof sales).map((r) => r.amount)).toEqual([5, '7', 10, 'n/a']);
		expect(call(Top, { rows: sales, field: 'amount', n: -1 })).toEqual([]);
	});

	it('Between filters numbers, dates and open ends', () => {
		expect(call(Between, { rows: sales, field: 'amount', min: 6, max: 10 })).toHaveLength(2);
		expect(
			call(Between, { rows: sales.slice(0, 3), field: 'date', min: '2026-01-06', max: null })
		).toEqual([sales[1], sales[2]]);
		expect(call(Between, { rows: sales, field: 'missing', min: 0 })).toEqual([]);
		expect(call(Between, { rows: sales, field: 'region', min: 'N', max: 'O' })).toEqual([
			sales[0],
			sales[2]
		]);
	});

	it('Bucket groups by period and fills gaps for sums', () => {
		expect(call(Bucket, { rows: sales, dateField: 'date', unit: 'week', field: 'amount' })).toEqual(
			[
				{ key: '2026-01-05', value: 15 },
				{ key: '2026-01-12', value: 0 },
				{ key: '2026-01-19', value: 7 }
			]
		);
		expect(call(Bucket, { rows: sales, dateField: 'date', unit: 'month' })).toEqual([
			{ key: '2026-01', value: 3 }
		]);
		// No zero rows for an average of nothing.
		expect(
			call(Bucket, { rows: sales, dateField: 'date', unit: 'week', field: 'amount', agg: 'avg' })
		).toEqual([
			{ key: '2026-01-05', value: 7.5 },
			{ key: '2026-01-19', value: 7 }
		]);
		expect(call(Bucket, { rows: sales, dateField: 'nope', unit: 'day' })).toEqual([]);
	});

	it('Cumulative and MovingAvg replace a field, or map numbers', () => {
		expect(call(Cumulative, { rows: [1, 2, 'x', 4], field: '' })).toEqual([1, 3, 3, 7]);
		expect(call(Cumulative, { rows: [{ v: 1 }, { v: 2 }], field: 'v' })).toEqual([
			{ v: 1 },
			{ v: 3 }
		]);
		expect(call(MovingAvg, { rows: [2, 4, 6, 8], field: '', window: 2 })).toEqual([2, 3, 5, 7]);
		expect(call(MovingAvg, { rows: [2, 4], field: '', window: 0 })).toEqual([2, 4]);
		expect(call(Cumulative, { rows: null, field: '' })).toEqual([]);
	});

	it('Histogram counts into equal bins', () => {
		expect(call(Histogram, { values: [1, 2, 2, 3, 9, 'x'], bins: 2, min: 0, max: 10 })).toEqual([
			{ key: '0', value: 4 },
			{ key: '5', value: 1 }
		]);
		expect(call(Histogram, { values: [5, 5], bins: 1 })).toEqual([{ key: '5', value: 2 }]);
		expect(call(Histogram, { values: [1], bins: 0 })).toEqual([]);
		expect(call(Histogram, { values: null, bins: 2 })).toEqual([
			{ key: '0', value: 0 },
			{ key: '0.5', value: 0 }
		]);
	});

	it('Stats summarizes numbers, zeros for none', () => {
		expect(call(Stats, { values: [2, 4, 4, 4, 5, 5, 7, 9] })).toEqual({
			count: 8,
			min: 2,
			max: 9,
			mean: 5,
			median: 4.5,
			stdev: 2
		});
		expect(call(Stats, { values: ['a', null] })).toEqual({
			count: 0,
			min: 0,
			max: 0,
			mean: 0,
			median: 0,
			stdev: 0
		});
	});
});
