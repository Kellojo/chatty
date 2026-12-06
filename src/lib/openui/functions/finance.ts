/** Money: loan payments and splitting a total without losing cents. */
import { defineFunction } from '@openuidev/lang-core';
import { z } from 'zod';
import { finiteOrNull, numberList, toList, toNum } from './helpers.js';

export const Payment = defineFunction({
	name: 'Payment',
	description: 'per period; rate: % per period',
	params: z.object({ principal: z.number(), rate: z.number(), periods: z.number() }),
	returns: z.number().nullable(),
	fn: ({ principal, rate, periods }) => {
		const [p, r, n] = [toNum(principal), toNum(rate), toNum(periods)];
		if (p === null || r === null || n === null || n <= 0) return null;
		const i = r / 100;
		return finiteOrNull(i === 0 ? p / n : (p * i) / (1 - (1 + i) ** -n));
	}
});

export const Allocate = defineFunction({
	name: 'Allocate',
	description: 'total split by weights, parts add up exactly',
	params: z.object({ total: z.number(), weights: numberList(), decimals: z.number().optional() }),
	returns: z.array(z.number()),
	fn: ({ total, weights, decimals }) => {
		const t = toNum(total);
		const ws = toList(weights).map(toNum);
		if (t === null || !ws.length || ws.some((w) => w === null || w < 0)) return [];
		const w = ws as number[];
		const sum = w.reduce((a, b) => a + b, 0);
		if (sum === 0) return w.map(() => 0);
		const d = toNum(decimals);
		const scale = 10 ** Math.min(6, Math.max(0, Math.round(d ?? 2)));
		const units = Math.round(Math.abs(t) * scale);
		const exact = w.map((x) => (units * x) / sum);
		const parts = exact.map(Math.floor);
		let left = units - parts.reduce((a, b) => a + b, 0);
		// Largest remainders get the leftover units, earlier items first on ties.
		const order = exact
			.map((x, i) => ({ i, rest: x - Math.floor(x) }))
			.sort((a, b) => b.rest - a.rest || a.i - b.i);
		for (const { i } of order) {
			if (left <= 0) break;
			parts[i] += 1;
			left -= 1;
		}
		return parts.map((p) => (t < 0 && p ? -p : p) / scale);
	}
});

export const financeFunctions = [Payment, Allocate];
