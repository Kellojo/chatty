import { describe, expect, it } from 'vitest';
import type { DefinedFunction } from '@openuidev/lang-core';
import { frozenEntropy, liveEntropy, volatileFunctions, volatileRuntime } from './volatile.js';
import { call } from './test-utils.js';

const byName = (fns: DefinedFunction[]) => Object.fromEntries(fns.map((f) => [f.name, f]));

describe('volatile functions', () => {
	it('draws in range, from live entropy', () => {
		const { Random, Pick, Shuffle } = byName(volatileFunctions(liveEntropy));
		for (let i = 0; i < 50; i++) {
			const die = call(Random, { min: 1, max: 6, integer: true }) as number;
			expect(Number.isInteger(die) && die >= 1 && die <= 6).toBe(true);
			const x = call(Random, { min: 5, max: 2 }) as number;
			expect(x >= 2 && x < 5).toBe(true);
		}
		expect(['a', 'b']).toContain(call(Pick, { list: ['a', 'b'] }));
		expect([...(call(Shuffle, { list: [1, 2, 3, 4] }) as number[])].sort()).toEqual([1, 2, 3, 4]);
	});

	it('answers bad input with null or an empty list', () => {
		const { Random, Pick, Shuffle } = byName(volatileFunctions(liveEntropy));
		expect(call(Random, { min: 'a', max: 2 })).toBeNull();
		expect(call(Random, { min: 1.2, max: 1.8, integer: true })).toBeNull();
		expect(call(Pick, { list: [] })).toBeNull();
		expect(call(Pick, { list: 'abc' })).toBeNull();
		expect(call(Shuffle, { list: undefined })).toEqual([]);
	});

	it('keeps the same values across evaluation passes of one program', () => {
		const entropy = frozenEntropy(42);
		const { Random, Shuffle, Pick } = byName(volatileFunctions(entropy));
		const pass = () => {
			entropy.beginPass();
			return [
				call(Random, { min: 0, max: 100 }),
				call(Random, { min: 0, max: 100 }),
				call(Shuffle, { list: [1, 2, 3, 4, 5, 6] }),
				call(Pick, { list: ['a', 'b', 'c', 'd'] })
			];
		};
		const first = pass();
		expect(pass()).toEqual(first);
		expect(pass()).toEqual(first);
		// Two identical calls in one pass still get their own draws.
		expect(first[0]).not.toBe(first[1]);
	});

	it('differs between program instances', () => {
		const draw = (seed: number) => {
			const { Random } = byName(volatileFunctions(frozenEntropy(seed)));
			return call(Random, { min: 0, max: 1 });
		};
		expect(draw(1)).not.toBe(draw(2));
		expect(draw(1)).toBe(draw(1));
	});

	it('freezes the clock per instance; live entropy reads it each call', () => {
		const at = new Date(2026, 11, 5, 9, 7);
		const { Now, Today } = byName(volatileFunctions(frozenEntropy(1, at)));
		expect(call(Now)).toBe(at.toISOString());
		expect(call(Today)).toBe('2026-12-05');
		expect(call(Now)).toBe(at.toISOString());
		const live = byName(volatileFunctions(liveEntropy));
		expect(call(live.Today)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
		expect(Date.parse(call(live.Now) as string)).toBeGreaterThan(at.getTime() - 1e12);
	});

	it('exposes the fns for the renderer to swap in', () => {
		const fns = volatileRuntime(frozenEntropy(7, new Date(0)));
		expect(Object.keys(fns).sort()).toEqual(['Now', 'Pick', 'Random', 'Shuffle', 'Today']);
		expect(fns.Now({} as never)).toBe(new Date(0).toISOString());
	});
});
