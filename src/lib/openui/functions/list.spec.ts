import { describe, expect, it } from 'vitest';
import {
	Append,
	Chunk,
	Concat,
	Find,
	Flatten,
	Includes,
	IndexOf,
	Prepend,
	Range,
	Remove,
	RemoveAt,
	Reverse,
	Slice,
	Take,
	Toggle,
	Unique,
	Update
} from './list.js';
import { MAX_ITEMS } from './helpers.js';
import { call } from './test-utils.js';

const people = [
	{ id: 1, name: 'Ann', done: false },
	{ id: 2, name: 'Bo', done: false }
];

describe('Range', () => {
	it('counts up to end, excluded, by step', () => {
		expect(call(Range, { start: 0, end: 3 })).toEqual([0, 1, 2]);
		expect(call(Range, { start: 1, end: 10, step: 3 })).toEqual([1, 4, 7]);
		expect(call(Range, { start: 3, end: 0, step: -1 })).toEqual([3, 2, 1]);
		expect(call(Range, { start: 0, end: 0.3, step: 0.1 })).toEqual([0, 0.1, 0.2]);
	});

	it('is empty for a wrong direction, a zero step or bad input, and capped', () => {
		expect(call(Range, { start: 3, end: 0 })).toEqual([]);
		expect(call(Range, { start: 0, end: 3, step: 0 })).toEqual([]);
		expect(call(Range, { start: 'a', end: 3 })).toEqual([]);
		expect(call(Range, { start: 0, end: Infinity })).toEqual([]);
		expect(call(Range, { start: 0, end: 1e9 })).toHaveLength(500);
	});
});

describe('list functions', () => {
	it('Append, Prepend and Concat return copies', () => {
		const list = [1, 2];
		expect(call(Append, { list, item: 3 })).toEqual([1, 2, 3]);
		expect(call(Prepend, { list, item: 0 })).toEqual([0, 1, 2]);
		expect(call(Concat, { list, more: [3, 4] })).toEqual([1, 2, 3, 4]);
		expect(list).toEqual([1, 2]);
		expect(call(Append, { list: null, item: 'x' })).toEqual(['x']);
		expect(call(Concat, { list: 'x', more: [1] })).toEqual([1]);
		const full = new Array(MAX_ITEMS).fill(0);
		expect(call(Append, { list: full, item: 1 })).toHaveLength(MAX_ITEMS);
	});

	it('Remove and RemoveAt drop items', () => {
		expect(call(Remove, { list: people, field: 'id', value: '1' })).toEqual([people[1]]);
		expect(call(Remove, { list: ['a', 'b', 'a'], field: '', value: 'a' })).toEqual(['b']);
		expect(call(RemoveAt, { list: ['a', 'b', 'c'], index: 1 })).toEqual(['a', 'c']);
		expect(call(RemoveAt, { list: ['a', 'b', 'c'], index: -1 })).toEqual(['a', 'b']);
		expect(call(RemoveAt, { list: ['a'], index: 5 })).toEqual(['a']);
		expect(call(RemoveAt, { list: ['a'], index: 'x' })).toEqual(['a']);
	});

	it('Update sets a field on matching items only', () => {
		const updated = call(Update, {
			list: [...people, 'stray'],
			field: 'id',
			value: 2,
			setField: 'done',
			setValue: true
		});
		expect(updated).toEqual([people[0], { ...people[1], done: true }, 'stray']);
		expect(people[1].done).toBe(false);
		expect(
			call(Update, { list: people, field: 'id', value: 2, setField: '', setValue: 1 })
		).toEqual(people);
	});

	it('Toggle adds or removes, Includes and IndexOf find', () => {
		expect(call(Toggle, { list: ['a', 'b'], item: 'a' })).toEqual(['b']);
		expect(call(Toggle, { list: ['a'], item: 'c' })).toEqual(['a', 'c']);
		expect(call(Includes, { list: [1, 2], item: '2' })).toBe(true);
		expect(call(Includes, { list: [[1], { a: 1 }], item: { a: 1 } })).toBe(true);
		expect(call(Includes, { list: 'hello', item: 'ell' })).toBe(true);
		expect(call(Includes, { list: 'hello', item: null })).toBe(false);
		expect(call(Includes, { list: 5, item: 5 })).toBe(false);
		expect(call(IndexOf, { list: ['a', 'b'], item: 'b' })).toBe(1);
		expect(call(IndexOf, { list: ['a'], item: 'z' })).toBe(-1);
	});

	it('Find finds by field, with dot paths', () => {
		const rows = [{ a: { b: 1 } }, { a: { b: 2 } }];
		expect(call(Find, { list: people, field: 'name', value: 'Bo' })).toBe(people[1]);
		expect(call(Find, { list: rows, field: 'a.b', value: 2 })).toBe(rows[1]);
		expect(call(Find, { list: people, field: 'name', value: 'Zed' })).toBeNull();
		expect(call(Find, { list: undefined, field: 'x', value: 1 })).toBeNull();
	});

	it('Take and Slice cut lists and text', () => {
		expect(call(Take, { list: [1, 2, 3], n: 2 })).toEqual([1, 2]);
		expect(call(Take, { list: [1, 2, 3], n: -2 })).toEqual([2, 3]);
		expect(call(Take, { list: [1, 2, 3], n: 'x' })).toEqual([]);
		expect(call(Slice, { list: [1, 2, 3, 4], start: 1, end: 3 })).toEqual([2, 3]);
		expect(call(Slice, { list: [1, 2, 3], start: -1 })).toEqual([3]);
		expect(call(Slice, { list: 'hello', start: 1, end: -1 })).toBe('ell');
		expect(call(Slice, { list: 7, start: 0 })).toEqual([]);
	});

	it('Unique, Reverse, Flatten and Chunk reshape', () => {
		expect(call(Unique, { list: [1, '1', 2, null, 'null', { a: 1 }, { a: 1 }] })).toEqual([
			1,
			2,
			null,
			'null',
			{ a: 1 }
		]);
		expect(call(Reverse, { list: [1, 2, 3] })).toEqual([3, 2, 1]);
		expect(call(Flatten, { list: [[1, 2], 3, [[4]]] })).toEqual([1, 2, 3, [4]]);
		expect(call(Chunk, { list: [1, 2, 3, 4, 5], size: 2 })).toEqual([[1, 2], [3, 4], [5]]);
		expect(call(Chunk, { list: [1, 2], size: 0 })).toEqual([]);
		expect(call(Reverse, { list: 'abc' })).toEqual([]);
	});
});
