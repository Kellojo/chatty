/** Math the expression language lacks: powers, roots, percentages, unit conversion. */
import { defineFunction } from '@openuidev/lang-core';
import { z } from 'zod';
import { finiteOrNull, toNum } from './helpers.js';

// The language has no power operator; compound interest and loans need one.
export const Pow = defineFunction({
	name: 'Pow',
	description: '',
	params: z.object({ base: z.number(), exponent: z.number() }),
	returns: z.number().nullable(),
	fn: ({ base, exponent }) => {
		const [b, e] = [toNum(base), toNum(exponent)];
		return b === null || e === null ? null : finiteOrNull(b ** e);
	}
});

export const Sqrt = defineFunction({
	name: 'Sqrt',
	description: 'null if negative',
	params: z.object({ number: z.number() }),
	returns: z.number().nullable(),
	fn: ({ number }) => {
		const n = toNum(number);
		return n === null || n < 0 ? null : Math.sqrt(n);
	}
});

export const Clamp = defineFunction({
	name: 'Clamp',
	description: '',
	params: z.object({ number: z.number(), min: z.number(), max: z.number() }),
	returns: z.number().nullable(),
	fn: ({ number, min, max }) => {
		const [n, a, b] = [toNum(number), toNum(min), toNum(max)];
		if (n === null || a === null || b === null) return null;
		return Math.min(Math.max(n, Math.min(a, b)), Math.max(a, b));
	}
});

export const Percent = defineFunction({
	name: 'Percent',
	description: 'part/total*100; 0 if total is 0',
	params: z.object({ part: z.number(), total: z.number() }),
	returns: z.number().nullable(),
	fn: ({ part, total }) => {
		const [p, t] = [toNum(part), toNum(total)];
		if (p === null || t === null) return null;
		return t === 0 ? 0 : finiteOrNull((p / t) * 100);
	}
});

export const Lerp = defineFunction({
	name: 'Lerp',
	description: 'a + (b-a)*t',
	params: z.object({ a: z.number(), b: z.number(), t: z.number() }),
	returns: z.number().nullable(),
	fn: ({ a, b, t }) => {
		const [x, y, k] = [toNum(a), toNum(b), toNum(t)];
		return x === null || y === null || k === null ? null : finiteOrNull(x + (y - x) * k);
	}
});

export const Change = defineFunction({
	name: 'Change',
	description: '% change; null if previous is 0',
	params: z.object({ current: z.number(), previous: z.number() }),
	returns: z.number().nullable(),
	fn: ({ current, previous }) => {
		const [c, p] = [toNum(current), toNum(previous)];
		if (c === null || p === null || p === 0) return null;
		return finiteOrNull(((c - p) / Math.abs(p)) * 100);
	}
});

/** Factor to the base unit of each kind (m, kg, l, m/s, m²). */
const UNITS: Record<string, [kind: string, factor: number]> = {
	mm: ['length', 0.001],
	cm: ['length', 0.01],
	m: ['length', 1],
	km: ['length', 1e3],
	in: ['length', 0.0254],
	ft: ['length', 0.3048],
	yd: ['length', 0.9144],
	mi: ['length', 1609.344],
	mg: ['mass', 1e-6],
	g: ['mass', 0.001],
	kg: ['mass', 1],
	oz: ['mass', 0.028349523125],
	lb: ['mass', 0.45359237],
	st: ['mass', 6.35029318],
	ml: ['volume', 0.001],
	l: ['volume', 1],
	tsp: ['volume', 0.00492892159375],
	tbsp: ['volume', 0.0147867647812],
	floz: ['volume', 0.0295735295625],
	cup: ['volume', 0.2365882365],
	pt: ['volume', 0.473176473],
	qt: ['volume', 0.946352946],
	gal: ['volume', 3.785411784],
	'm/s': ['speed', 1],
	'km/h': ['speed', 1 / 3.6],
	mph: ['speed', 0.44704],
	kn: ['speed', 0.514444],
	m2: ['area', 1],
	km2: ['area', 1e6],
	ft2: ['area', 0.09290304],
	ha: ['area', 1e4],
	acre: ['area', 4046.8564224]
};
const TEMPS = new Set(['c', 'f', 'k']);
const toCelsius = (v: number, u: string) =>
	u === 'f' ? ((v - 32) * 5) / 9 : u === 'k' ? v - 273.15 : v;
const fromCelsius = (v: number, u: string) =>
	u === 'f' ? (v * 9) / 5 + 32 : u === 'k' ? v + 273.15 : v;

export const Convert = defineFunction({
	name: 'Convert',
	description:
		'units: mm cm m km in ft yd mi mg g kg oz lb st ml l tsp tbsp floz cup pt qt gal m/s km/h mph kn m2 km2 ft2 ha acre c f k',
	params: z.object({ value: z.number(), from: z.string(), to: z.string() }),
	returns: z.number().nullable(),
	fn: ({ value, from, to }) => {
		const v = toNum(value);
		if (v === null || typeof from !== 'string' || typeof to !== 'string') return null;
		const [a, b] = [from.trim().toLowerCase(), to.trim().toLowerCase()];
		if (TEMPS.has(a) && TEMPS.has(b)) return finiteOrNull(fromCelsius(toCelsius(v, a), b));
		const [ua, ub] = [a, b].map((u) => (Object.hasOwn(UNITS, u) ? UNITS[u] : undefined));
		if (!ua || !ub || ua[0] !== ub[0]) return null;
		return finiteOrNull((v * ua[1]) / ub[1]);
	}
});

export const mathFunctions = [Pow, Sqrt, Clamp, Percent, Lerp, Change, Convert];
