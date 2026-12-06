/**
 * Shared bits of the library functions (`@Name(...)` in OpenUI Lang).
 *
 * lang-core validates arguments leniently: a mismatch is reported but the
 * value still reaches `fn`. So every function reads its arguments through
 * these coercions and answers bad input with a safe fallback (null, [] or "")
 * instead of throwing.
 */
import { z } from 'zod';

/** Cap on the items a function builds, so a typo can't freeze the page. */
export const MAX_ITEMS = 10_000;

export const anyList = () => z.array(z.any());
export const numberList = () => z.array(z.number());
/** A date: "YYYY-MM-DD", an ISO date-time or a timestamp. */
export const dateArg = () => z.union([z.string(), z.number()]);
export const aggArg = () => z.enum(['sum', 'avg', 'count', 'min', 'max']);
export type Agg = 'sum' | 'avg' | 'count' | 'min' | 'max';

/** A finite number (numeric strings too), else null. */
export function toNum(value: unknown): number | null {
	if (typeof value === 'number') return Number.isFinite(value) ? value : null;
	if (typeof value === 'string' && value.trim() !== '') {
		const n = Number(value);
		return Number.isFinite(n) ? n : null;
	}
	return null;
}

/** The finite number, else null: what a math function returns for overflow or NaN. */
export const finiteOrNull = (value: number): number | null =>
	Number.isFinite(value) ? value : null;

/** The array, or an empty one. */
export const toList = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

/** Text: strings as they are, numbers and booleans spelled out, else "". */
export function toText(value: unknown): string {
	if (typeof value === 'string') return value;
	if (typeof value === 'number' || typeof value === 'boolean') return String(value);
	return '';
}

/** Reads `field` from an item, with dot paths; "" is the item itself, like @Filter. */
export function read(item: unknown, field: unknown): unknown {
	if (typeof field !== 'string' || !field) return item;
	let cur: unknown = item;
	for (const key of field.split('.')) {
		if (cur == null || typeof cur !== 'object') return undefined;
		cur = (cur as Record<string, unknown>)[key];
	}
	return cur;
}

/**
 * Equality by value: lists and objects compare item by item, and a number
 * matches its string form (ids from inputs are often strings).
 */
export function same(a: unknown, b: unknown): boolean {
	if (a === b) return true;
	if (
		(typeof a === 'number' && typeof b === 'string') ||
		(typeof a === 'string' && typeof b === 'number')
	) {
		return String(a) === String(b);
	}
	if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;
	if (Array.isArray(a) !== Array.isArray(b)) return false;
	if (Array.isArray(a)) {
		const other = b as unknown[];
		return a.length === other.length && a.every((x, i) => same(x, other[i]));
	}
	const ra = a as Record<string, unknown>;
	const rb = b as Record<string, unknown>;
	const ka = Object.keys(ra);
	return (
		ka.length === Object.keys(rb).length &&
		ka.every((k) => Object.hasOwn(rb, k) && same(ra[k], rb[k]))
	);
}

/** Aggregates the numbers read from rows; count counts rows. */
export function aggregate(rows: unknown[], field: unknown, how: Agg): number {
	if (how === 'count') return rows.length;
	const values = rows.map((r) => toNum(read(r, field ?? ''))).filter((v) => v !== null);
	if (!values.length) return 0;
	switch (how) {
		case 'sum':
			return values.reduce((a, b) => a + b, 0);
		case 'avg':
			return values.reduce((a, b) => a + b, 0) / values.length;
		case 'min':
			return values.reduce((a, b) => Math.min(a, b));
		case 'max':
			return values.reduce((a, b) => Math.max(a, b));
	}
}

/** Groups rows by a key in first-seen order; a missing key is "Unknown". */
export function groups(rows: unknown[], key: unknown): Map<string | number, unknown[]> {
	const out = new Map<string | number, unknown[]>();
	for (const row of rows) {
		const raw = read(row, key);
		const k = typeof raw === 'number' ? raw : raw == null || raw === '' ? 'Unknown' : String(raw);
		const bucket = out.get(k);
		if (bucket) bucket.push(row);
		else out.set(k, [row]);
	}
	return out;
}

/** A whole number from `value` (truncated), or `fallback`. */
export function toInt(value: unknown, fallback: number): number {
	const n = toNum(value);
	return n === null ? fallback : Math.trunc(n);
}
