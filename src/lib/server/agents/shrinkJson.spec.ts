import { describe, expect, it } from 'vitest';
import { dropEmpty, shrinkJson, toColumnar, type Json } from './shrinkJson.js';

const issues = Array.from({ length: 5 }, (_, i) => ({
	number: i + 1,
	title: `Issue ${i + 1}`,
	repository: 'acme/web',
	labels: i % 2 ? ['bug'] : [],
	assignee: i === 2 ? null : 'alice',
	body: ''
}));

describe('dropEmpty', () => {
	it('removes null, empty string, empty array and empty object fields at any depth', () => {
		expect(
			dropEmpty({ a: 1, b: null, c: '', d: [], e: {}, f: { g: null, h: 0, i: false } })
		).toEqual({ a: 1, f: { h: 0, i: false } });
	});

	it('keeps array items in place, even empty ones', () => {
		expect(dropEmpty([null, '', { a: null }, 1])).toEqual([null, '', {}, 1]);
	});
});

describe('toColumnar', () => {
	it('writes an array of objects as a table and hoists fields equal on every row', () => {
		expect(toColumnar(dropEmpty(issues))).toEqual({
			count: 5,
			same_for_all: { repository: 'acme/web' },
			columns: ['number', 'title', 'assignee', 'labels'],
			rows: [
				[1, 'Issue 1', 'alice', null],
				[2, 'Issue 2', 'alice', ['bug']],
				[3, 'Issue 3', null, null],
				[4, 'Issue 4', 'alice', ['bug']],
				[5, 'Issue 5', 'alice', null]
			]
		});
	});

	it('converts nested arrays too', () => {
		const result = toColumnar({ total: 5, items: issues }) as { total: number; items: object };
		expect(result.total).toBe(5);
		expect(result.items).toHaveProperty('columns');
	});

	it('leaves short arrays, mixed arrays and arrays of scalars alone', () => {
		const two = issues.slice(0, 2);
		expect(toColumnar(two)).toEqual(two);
		expect(toColumnar([1, 2, 3, 4])).toEqual([1, 2, 3, 4]);
		const mixed = [...issues, 'x'];
		expect(toColumnar(mixed)).toEqual(mixed);
	});

	it('keeps the plain array when a table would be longer', () => {
		const unrelated: Json[] = [{ a: 1 }, { b: 2 }, { c: 3 }];
		expect(toColumnar(unrelated)).toEqual(unrelated);
	});
});

describe('shrinkJson', () => {
	const pretty = JSON.stringify(issues, null, 2);

	it('is null for text that is not a JSON object or array', () => {
		expect(shrinkJson('plain text', 10)).toBeNull();
		expect(shrinkJson('{not json', 10)).toBeNull();
		expect(shrinkJson('"a string"', 1)).toBeNull();
	});

	it('stops at the minified form when that already fits', () => {
		const out = shrinkJson(pretty, 10_000)!;
		expect(JSON.parse(out)).toEqual(dropEmpty(issues));
	});

	it('falls through to the table when minified does not fit', () => {
		const minified = JSON.stringify(dropEmpty(issues));
		const out = shrinkJson(pretty, minified.length - 1)!;
		expect(out.length).toBeLessThan(minified.length);
		expect(JSON.parse(out)).toHaveProperty('same_for_all', { repository: 'acme/web' });
	});

	it('accepts surrounding whitespace', () => {
		expect(shrinkJson(`\n  ${pretty}\n`, 10_000)).not.toBeNull();
	});
});
