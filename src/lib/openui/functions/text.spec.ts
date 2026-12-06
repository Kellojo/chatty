import { describe, expect, it } from 'vitest';
import {
	Capitalize,
	Default,
	Duration,
	Format,
	Join,
	Lower,
	Pad,
	Plural,
	Replace,
	Split,
	Trim,
	Upper
} from './text.js';
import { call } from './test-utils.js';

/** What the reader's locale makes of a number, as Format should show it. */
const local = (value: number, options: Intl.NumberFormatOptions) =>
	value.toLocaleString(undefined, options);

describe('Format', () => {
	it('adds separators and rounds, decimals second (older programs)', () => {
		expect(call(Format, { value: 1234567.891 })).toBe(
			local(1234567.891, { minimumFractionDigits: 0, maximumFractionDigits: 2 })
		);
		expect(call(Format, { value: 1001.4, decimals: 0 })).toBe(local(1001, {}));
		expect(call(Format, { value: 2, decimals: 2 })).toBe(
			local(2, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
		);
		expect(call(Format, { value: 1, decimals: 99 })).toBe(
			local(1, { minimumFractionDigits: 10, maximumFractionDigits: 10 })
		);
	});

	it('formats currency, percent and compact kinds', () => {
		expect(call(Format, { value: 1234.5, kind: 'currency', currency: 'eur' })).toBe(
			local(1234.5, { style: 'currency', currency: 'EUR', minimumFractionDigits: 2 })
		);
		// An unknown code falls back to USD rather than failing.
		expect(call(Format, { value: 5, kind: 'currency', currency: 'nope' })).toBe(
			local(5, { style: 'currency', currency: 'USD', minimumFractionDigits: 2 })
		);
		expect(call(Format, { value: 45, kind: 'percent' })).toBe(
			`${local(45, { maximumFractionDigits: 1 })}%`
		);
		expect(call(Format, { value: 1_200_000, kind: 'compact' })).toBe(
			local(1_200_000, { notation: 'compact', maximumFractionDigits: 1 })
		);
	});

	it('is empty for a non-number', () => {
		expect(call(Format, { value: 'abc' })).toBe('');
		expect(call(Format, { value: Infinity })).toBe('');
		expect(call(Format, { value: '12', decimals: 'x' })).toBe(
			local(12, { maximumFractionDigits: 2 })
		);
	});
});

describe('text functions', () => {
	it('Join joins items or a field, skipping nulls', () => {
		expect(call(Join, { list: ['a', 'b', null, 3] })).toBe('a, b, 3');
		expect(call(Join, { list: [{ n: 'x' }, { n: 'y' }, {}], sep: ' / ', field: 'n' })).toBe(
			'x / y'
		);
		expect(call(Join, { list: [[1], { a: 1 }], sep: ';' })).toBe('[1];{"a":1}');
		expect(call(Join, { list: 'nope' })).toBe('');
	});

	it('Plural picks the word form', () => {
		expect(call(Plural, { n: 1, word: 'guest' })).toBe(`${local(1, {})} guest`);
		expect(call(Plural, { n: 3, word: 'guest' })).toBe(`${local(3, {})} guests`);
		expect(call(Plural, { n: 2, word: 'child', plural: 'children' })).toBe(
			`${local(2, {})} children`
		);
		expect(call(Plural, { n: 'x', word: 'day' })).toBe(`${local(0, {})} days`);
	});

	it('Pad pads the start, within limits', () => {
		expect(call(Pad, { value: 7, length: 2 })).toBe('07');
		expect(call(Pad, { value: 'ab', length: 5, char: '*' })).toBe('***ab');
		expect(call(Pad, { value: 'abc', length: 2 })).toBe('abc');
		expect(call(Pad, { value: 1, length: 1e9 })).toHaveLength(1000);
		expect(call(Pad, { value: null, length: 'x' })).toBe('');
	});

	it('changes case and trims', () => {
		expect(call(Upper, { text: 'abc' })).toBe('ABC');
		expect(call(Lower, { text: 'ÄBC' })).toBe('äbc');
		expect(call(Trim, { text: '  a b  ' })).toBe('a b');
		expect(call(Capitalize, { text: 'new york-city (east) "x"' })).toBe('New York-City (East) "X"');
		expect(call(Upper, { text: 5 })).toBe('5');
		expect(call(Capitalize, { text: {} })).toBe('');
	});

	it('Split splits, trims and drops empty parts', () => {
		expect(call(Split, { text: 'a, b,,c' })).toEqual(['a', 'b', 'c']);
		expect(call(Split, { text: 'a|b', sep: '|' })).toEqual(['a', 'b']);
		expect(call(Split, { text: 'ab', sep: '' })).toEqual(['a', 'b']);
		expect(call(Split, { text: null })).toEqual([]);
	});

	it('Replace replaces every match, literally', () => {
		expect(call(Replace, { text: 'a.b.c', find: '.', replacement: '-' })).toBe('a-b-c');
		expect(call(Replace, { text: 'abc', find: '', replacement: '-' })).toBe('abc');
		expect(call(Replace, { text: 'abc', find: 'b', replacement: null })).toBe('ac');
	});

	it('Duration spells out seconds', () => {
		expect(call(Duration, { seconds: 4800 })).toBe('1h 20m');
		expect(call(Duration, { seconds: 3600 })).toBe('1h');
		expect(call(Duration, { seconds: 245 })).toBe('4m 05s');
		expect(call(Duration, { seconds: 45 })).toBe('45s');
		expect(call(Duration, { seconds: -90 })).toBe('-1m 30s');
		expect(call(Duration, { seconds: 4800, style: 'clock' })).toBe('1:20:00');
		expect(call(Duration, { seconds: 245, style: 'clock' })).toBe('4:05');
		expect(call(Duration, { seconds: 'soon' })).toBe('');
	});

	it('Default falls back for empty values only', () => {
		expect(call(Default, { value: null, fallback: 0 })).toBe(0);
		expect(call(Default, { fallback: 0 })).toBe(0);
		expect(call(Default, { value: '', fallback: 'n/a' })).toBe('n/a');
		expect(call(Default, { value: NaN, fallback: 1 })).toBe(1);
		expect(call(Default, { value: 0, fallback: 1 })).toBe(0);
		expect(call(Default, { value: false, fallback: true })).toBe(false);
	});
});
