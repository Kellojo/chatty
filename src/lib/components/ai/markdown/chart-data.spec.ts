import { describe, expect, it } from 'vitest';
import { chartHeadline, chartRows, chartSummary, chartTotal, lastDefined } from './chart-data.js';
import type { ChartPayload } from './chart-payload.js';

const line = (data: (number | null)[], labels = ['Mon', 'Tue', 'Wed', 'Thu']): ChartPayload => ({
	type: 'line',
	labels,
	datasets: [{ label: 'Visits', data }]
});

describe('chartRows', () => {
	it('keeps missing and null values as gaps instead of zeros', () => {
		const rows = chartRows(line([4, null, 6]));
		expect(rows.map((r) => r.ds0)).toEqual([4, null, 6, null]);
	});

	it('keys rows by position so repeated labels stay apart', () => {
		const rows = chartRows(line([1, 2], ['Mon', 'Mon']));
		expect(rows.map((r) => r.x)).toEqual(['0', '1']);
	});
});

describe('lastDefined', () => {
	it('skips trailing gaps', () => {
		expect(lastDefined([1, 2, null, null])).toBe(1);
		expect(lastDefined([null])).toBe(-1);
	});
});

describe('chartHeadline', () => {
	it('shows the newest value of a line and its change since the first point', () => {
		expect(chartHeadline(line([100, 120, 150, null]))).toEqual({
			value: 150,
			caption: 'Wed',
			change: { ratio: 0.5, since: 'Mon' }
		});
	});

	it('leaves out the change when the first value is zero', () => {
		expect(chartHeadline(line([0, 5]))?.change).toBeUndefined();
	});

	it('shows the highest bar', () => {
		const bar: ChartPayload = { ...line([3, 9, 4]), type: 'bar' };
		expect(chartHeadline(bar)).toEqual({ value: 9, caption: 'Highest · Tue' });
	});

	it('has no headline for several series, pies or empty data', () => {
		const multi: ChartPayload = { ...line([1]), datasets: [{ data: [1] }, { data: [2] }] };
		expect(chartHeadline(multi)).toBeNull();
		expect(chartHeadline({ ...line([1, 2]), type: 'pie' })).toBeNull();
		expect(chartHeadline(line([null, null]))).toBeNull();
	});
});

describe('chartTotal and chartSummary', () => {
	it('sums the present values', () => {
		expect(chartTotal([1, null, 2.5])).toBe(3.5);
	});

	it('describes the chart for screen readers', () => {
		const fmt = (v: number) => String(v);
		expect(chartSummary({ ...line([1, 2]), title: 'Traffic' }, fmt)).toBe(
			'Line chart: Traffic. Visits, Mon to Thu. 2 values missing.'
		);
		expect(chartSummary(line([1, 2, null, 4]), fmt)).toBe(
			'Line chart. Visits, Mon to Thu. 1 value missing.'
		);
		expect(chartSummary({ ...line([1, 2, 3]), type: 'pie', labels: ['a', 'b', 'c'] }, fmt)).toBe(
			'Pie chart. 3 slices, total 6.'
		);
	});
});
