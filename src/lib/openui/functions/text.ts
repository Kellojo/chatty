/** Text: number formatting, joining and splitting, case, padding, durations. */
import { defineFunction } from '@openuidev/lang-core';
import { z } from 'zod';
import { MAX_ITEMS, anyList, read, toInt, toList, toNum, toText } from './helpers.js';

/** Formats in the reader's locale; an unknown currency code falls back to USD. */
function format(value: number, options: Intl.NumberFormatOptions): string {
	try {
		return value.toLocaleString(undefined, options);
	} catch {
		try {
			return value.toLocaleString(undefined, { ...options, currency: 'USD' });
		} catch {
			return String(value);
		}
	}
}

const currencyCode = (code: unknown) => {
	const upper = typeof code === 'string' ? code.trim().toUpperCase() : '';
	return /^[A-Z]{3}$/.test(upper) ? upper : 'USD';
};

// Rounds and adds the reader's thousands separators, which string concatenation lacks.
// `decimals` comes second (before the reference library's `kind`) so older programs
// written as @Format(x, 2) keep working.
export const Format = defineFunction({
	name: 'Format',
	description: '',
	params: z.object({
		value: z.number(),
		decimals: z.number().optional(),
		kind: z.enum(['number', 'currency', 'percent', 'compact']).optional(),
		currency: z.string().optional()
	}),
	returns: z.string(),
	fn: ({ value, decimals, kind, currency }) => {
		const v = toNum(value);
		if (v === null) return '';
		const raw = toNum(decimals);
		const d = raw === null ? undefined : Math.min(10, Math.max(0, Math.round(raw)));
		const digits = (max: number, min = 0): Intl.NumberFormatOptions =>
			d === undefined
				? { minimumFractionDigits: min, maximumFractionDigits: max }
				: { minimumFractionDigits: d, maximumFractionDigits: d };
		switch (kind) {
			case 'currency':
				return format(v, { style: 'currency', currency: currencyCode(currency), ...digits(2, 2) });
			case 'percent':
				return `${format(v, digits(1))}%`;
			case 'compact':
				return format(v, {
					notation: 'compact',
					...digits(1),
					...(currency ? { style: 'currency', currency: currencyCode(currency) } : {})
				});
			default:
				return format(v, digits(2));
		}
	}
});

export const Join = defineFunction({
	name: 'Join',
	description: '',
	params: z.object({ list: anyList(), sep: z.string().optional(), field: z.string().optional() }),
	returns: z.string(),
	fn: ({ list, sep, field }) =>
		toList(list)
			.map((item) => read(item, field ?? ''))
			.filter((v) => v != null)
			.map((v) => (typeof v === 'object' ? JSON.stringify(v) : String(v)))
			.join(typeof sep === 'string' ? sep : ', ')
});

export const Plural = defineFunction({
	name: 'Plural',
	description: '(3, "guest") → "3 guests"',
	params: z.object({ n: z.number(), word: z.string(), plural: z.string().optional() }),
	returns: z.string(),
	fn: ({ n, word, plural }) => {
		const count = toNum(n) ?? 0;
		const one = toText(word);
		const many = typeof plural === 'string' ? plural : `${one}s`;
		return `${format(count, { maximumFractionDigits: 2 })} ${Math.abs(count) === 1 ? one : many}`;
	}
});

export const Pad = defineFunction({
	name: 'Pad',
	description: '(7, 2) → "07"',
	params: z.object({
		value: z.union([z.string(), z.number()]),
		length: z.number(),
		char: z.string().optional()
	}),
	returns: z.string(),
	fn: ({ value, length, char }) =>
		toText(value).padStart(
			Math.min(Math.max(toInt(length, 0), 0), 1000),
			typeof char === 'string' && char ? char : '0'
		)
});

export const Upper = defineFunction({
	name: 'Upper',
	description: '',
	params: z.object({ text: z.string() }),
	returns: z.string(),
	fn: ({ text }) => toText(text).toUpperCase()
});

export const Lower = defineFunction({
	name: 'Lower',
	description: '',
	params: z.object({ text: z.string() }),
	returns: z.string(),
	fn: ({ text }) => toText(text).toLowerCase()
});

export const Trim = defineFunction({
	name: 'Trim',
	description: '',
	params: z.object({ text: z.string() }),
	returns: z.string(),
	fn: ({ text }) => toText(text).trim()
});

export const Capitalize = defineFunction({
	name: 'Capitalize',
	description: 'each word',
	params: z.object({ text: z.string() }),
	returns: z.string(),
	fn: ({ text }) =>
		toText(text).replace(
			/(^|[\s\-(/"])(\p{L})/gu,
			(_, before: string, letter: string) => before + letter.toUpperCase()
		)
});

export const Split = defineFunction({
	name: 'Split',
	description: 'sep default ","; parts trimmed, empty dropped',
	params: z.object({ text: z.string(), sep: z.string().optional() }),
	returns: z.array(z.string()),
	fn: ({ text, sep }) =>
		toText(text)
			.split(typeof sep === 'string' ? sep : ',')
			.map((p) => p.trim())
			.filter((p) => p !== '')
			.slice(0, MAX_ITEMS)
});

export const Replace = defineFunction({
	name: 'Replace',
	description: 'every match',
	params: z.object({ text: z.string(), find: z.string(), replacement: z.string() }),
	returns: z.string(),
	fn: ({ text, find, replacement }) => {
		const s = toText(text);
		const f = toText(find);
		return f === '' ? s : s.split(f).join(toText(replacement));
	}
});

export const Duration = defineFunction({
	name: 'Duration',
	description: 'seconds → "1h 20m"; clock: "1:20:00"',
	params: z.object({ seconds: z.number(), style: z.enum(['short', 'clock']).optional() }),
	returns: z.string(),
	fn: ({ seconds, style }) => {
		const secs = toNum(seconds);
		if (secs === null) return '';
		const sign = secs < 0 ? '-' : '';
		const total = Math.round(Math.abs(secs));
		const [h, m, s] = [Math.floor(total / 3600), Math.floor((total % 3600) / 60), total % 60];
		const two = (n: number) => String(n).padStart(2, '0');
		if (style === 'clock') return sign + (h ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`);
		if (h) return `${sign}${h}h${m ? ` ${m}m` : ''}`;
		if (m) return `${sign}${m}m${s ? ` ${two(s)}s` : ''}`;
		return `${sign}${s}s`;
	}
});

export const Default = defineFunction({
	name: 'Default',
	description: 'fallback if value is null, "" or NaN',
	params: z.object({ value: z.any().optional(), fallback: z.any() }),
	fn: ({ value, fallback }): unknown =>
		value == null || value === '' || (typeof value === 'number' && Number.isNaN(value))
			? fallback
			: value
});

export const textFunctions = [
	Format,
	Join,
	Plural,
	Pad,
	Upper,
	Lower,
	Trim,
	Capitalize,
	Split,
	Replace,
	Duration,
	Default
];
