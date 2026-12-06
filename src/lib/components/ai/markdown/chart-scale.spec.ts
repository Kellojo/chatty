import { describe, expect, it } from 'vitest';
import { niceScale } from './chart-scale.js';

describe('niceScale', () => {
	it('ends on a labelled tick above the highest value', () => {
		expect(niceScale([12, 28, 19])).toEqual({ domain: [0, 30], ticks: [0, 10, 20, 30] });
	});

	it('rounds large values to round steps', () => {
		const { domain, ticks } = niceScale([180_000, 265_000, 280_000]);
		expect(domain).toEqual([0, 300_000]);
		expect(ticks.at(-1)).toBe(300_000);
	});

	it('includes zero and negative values', () => {
		const { domain, ticks } = niceScale([-7, 4]);
		expect(domain[0]).toBeLessThanOrEqual(-7);
		expect(ticks).toContain(0);
	});

	it('handles all-zero and empty data', () => {
		expect(niceScale([0, 0]).domain).toEqual([0, 1]);
		expect(niceScale([]).domain).toEqual([0, 1]);
	});

	it('keeps fractional ticks free of float drift', () => {
		expect(niceScale([0.3]).ticks).toEqual([0, 0.1, 0.2, 0.3]);
	});
});
