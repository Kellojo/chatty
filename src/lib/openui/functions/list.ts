/**
 * Lists: build and edit the lists `$variables` hold (always as copies, so
 * `@Set($items, @Append($items, $new))` works), search and slice them.
 */
import { defineFunction } from '@openuidev/lang-core';
import { z } from 'zod';
import { MAX_ITEMS, anyList, read, same, toInt, toList, toNum } from './helpers.js';

/** Most items @Range makes: it usually feeds @Each, which renders one part per item. */
const MAX_RANGE = 500;

const at = (i: number, length: number) => (i < 0 ? length + i : i);
const isRecord = (v: unknown): v is Record<string, unknown> =>
	typeof v === 'object' && v !== null && !Array.isArray(v);

export const Range = defineFunction({
	name: 'Range',
	description: 'end excluded, max 500',
	params: z.object({ start: z.number(), end: z.number(), step: z.number().optional() }),
	returns: z.array(z.number()),
	fn: ({ start, end, step }) => {
		const [a, b] = [toNum(start), toNum(end)];
		const by = step === undefined ? 1 : toNum(step);
		if (a === null || b === null || !by) return [];
		const count = Math.min(MAX_RANGE, Math.max(0, Math.ceil((b - a) / by)));
		const whole = Number.isInteger(a) && Number.isInteger(by);
		return Array.from({ length: count }, (_, i) =>
			whole ? a + i * by : Number((a + i * by).toPrecision(12))
		);
	}
});

export const Append = defineFunction({
	name: 'Append',
	description: '',
	params: z.object({ list: anyList(), item: z.any() }),
	returns: anyList(),
	fn: ({ list, item }) => {
		const l = toList(list);
		return l.length >= MAX_ITEMS ? [...l] : [...l, item];
	}
});

export const Prepend = defineFunction({
	name: 'Prepend',
	description: '',
	params: z.object({ list: anyList(), item: z.any() }),
	returns: anyList(),
	fn: ({ list, item }) => {
		const l = toList(list);
		return l.length >= MAX_ITEMS ? [...l] : [item, ...l];
	}
});

export const Concat = defineFunction({
	name: 'Concat',
	description: '',
	params: z.object({ list: anyList(), more: anyList() }),
	returns: anyList(),
	fn: ({ list, more }) => [...toList(list), ...toList(more)].slice(0, MAX_ITEMS)
});

export const Remove = defineFunction({
	name: 'Remove',
	description: 'items whose field == value; field "": the items',
	params: z.object({ list: anyList(), field: z.string(), value: z.any() }),
	returns: anyList(),
	fn: ({ list, field, value }) => toList(list).filter((item) => !same(read(item, field), value))
});

export const RemoveAt = defineFunction({
	name: 'RemoveAt',
	description: 'negative: from the end',
	params: z.object({ list: anyList(), index: z.number() }),
	returns: anyList(),
	fn: ({ list, index }) => {
		const l = toList(list);
		const i = at(toInt(index, l.length), l.length);
		return l.filter((_, j) => j !== i);
	}
});

export const Update = defineFunction({
	name: 'Update',
	description: 'sets setField on items whose field == value',
	params: z.object({
		list: anyList(),
		field: z.string(),
		value: z.any(),
		setField: z.string(),
		setValue: z.any()
	}),
	returns: anyList(),
	fn: ({ list, field, value, setField, setValue }) =>
		toList(list).map((item) =>
			isRecord(item) && typeof setField === 'string' && setField && same(read(item, field), value)
				? { ...item, [setField]: setValue }
				: item
		)
});

export const Toggle = defineFunction({
	name: 'Toggle',
	description: 'adds item, or removes it if present',
	params: z.object({ list: anyList(), item: z.any() }),
	returns: anyList(),
	fn: ({ list, item }) => {
		const l = toList(list);
		return l.some((x) => same(x, item)) ? l.filter((x) => !same(x, item)) : [...l, item];
	}
});

export const Includes = defineFunction({
	name: 'Includes',
	description: 'list has item, or text contains it',
	params: z.object({ list: z.union([anyList(), z.string()]), item: z.any() }),
	returns: z.boolean(),
	fn: ({ list, item }) =>
		typeof list === 'string'
			? item != null && list.includes(String(item))
			: toList(list).some((x) => same(x, item))
});

export const Find = defineFunction({
	name: 'Find',
	description: 'first item whose field == value, or null',
	params: z.object({ list: anyList(), field: z.string(), value: z.any() }),
	fn: ({ list, field, value }): unknown =>
		toList(list).find((item) => same(read(item, field), value)) ?? null
});

export const IndexOf = defineFunction({
	name: 'IndexOf',
	description: '-1 if missing',
	params: z.object({ list: anyList(), item: z.any() }),
	returns: z.number(),
	fn: ({ list, item }) => toList(list).findIndex((x) => same(x, item))
});

export const Take = defineFunction({
	name: 'Take',
	description: 'first n; negative: last n',
	params: z.object({ list: anyList(), n: z.number() }),
	returns: anyList(),
	fn: ({ list, n }) => {
		const l = toList(list);
		const k = toInt(n, 0);
		return k >= 0 ? l.slice(0, k) : l.slice(k);
	}
});

export const Slice = defineFunction({
	name: 'Slice',
	description: 'of a list or text; end excluded',
	params: z.object({
		list: z.union([anyList(), z.string()]),
		start: z.number(),
		end: z.number().optional()
	}),
	returns: z.union([anyList(), z.string()]),
	fn: ({ list, start, end }) => {
		const from = toInt(start, 0);
		const to = end === undefined ? undefined : toInt(end, Infinity);
		return typeof list === 'string' ? list.slice(from, to) : toList(list).slice(from, to);
	}
});

export const Unique = defineFunction({
	name: 'Unique',
	description: '',
	params: z.object({ list: anyList() }),
	returns: anyList(),
	fn: ({ list }) => {
		const primitives = new Set<string>();
		const objects: unknown[] = [];
		return toList(list).filter((item) => {
			if (item === null || typeof item !== 'object') {
				// 1 and "1" are the same item, as in `same`; null isn't "null".
				const key = item == null ? `\0${String(item)}` : String(item);
				if (primitives.has(key)) return false;
				primitives.add(key);
				return true;
			}
			if (objects.some((kept) => same(kept, item))) return false;
			objects.push(item);
			return true;
		});
	}
});

export const Reverse = defineFunction({
	name: 'Reverse',
	description: '',
	params: z.object({ list: anyList() }),
	returns: anyList(),
	fn: ({ list }) => [...toList(list)].reverse()
});

export const Flatten = defineFunction({
	name: 'Flatten',
	description: 'one level',
	params: z.object({ list: anyList() }),
	returns: anyList(),
	fn: ({ list }) =>
		toList(list)
			.flatMap((item) => (Array.isArray(item) ? item : [item]))
			.slice(0, MAX_ITEMS)
});

export const Chunk = defineFunction({
	name: 'Chunk',
	description: 'lists of size items',
	params: z.object({ list: anyList(), size: z.number() }),
	returns: z.array(anyList()),
	fn: ({ list, size }) => {
		const l = toList(list);
		const n = toInt(size, 0);
		if (n < 1) return [];
		const out: unknown[][] = [];
		for (let i = 0; i < l.length; i += n) out.push(l.slice(i, i + n));
		return out;
	}
});

export const listFunctions = [
	Range,
	Append,
	Prepend,
	Concat,
	Remove,
	RemoveAt,
	Update,
	Toggle,
	Includes,
	Find,
	IndexOf,
	Take,
	Slice,
	Unique,
	Reverse,
	Flatten,
	Chunk
];
