import { describe, expect, it } from 'vitest';
import { fitHeight, MAX_FIT_HEIGHT } from './page-fit.js';

const fit = (page: (viewport: number) => number, start = 640) =>
	fitHeight(async (v) => Math.max(v, page(v)), start);

describe('fitHeight', () => {
	it('takes the content height, never less than the start and at most the maximum', async () => {
		expect(await fit(() => 900.4)).toBe(901);
		expect(await fit(() => 300)).toBe(640);
		expect(await fit(() => 5000)).toBe(MAX_FIT_HEIGHT);
		expect(await fit(() => 5000, 2400)).toBe(2400);
	});

	it('leaves pages alone that grow with their viewport', async () => {
		expect(await fit((v) => v + 50)).toBe(640);
		expect(await fit((v) => v + 3000)).toBe(640);
	});
});
