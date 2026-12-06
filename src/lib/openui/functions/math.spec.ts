import { describe, expect, it } from 'vitest';
import { Change, Clamp, Convert, Lerp, Percent, Pow, Sqrt } from './math.js';
import { Allocate, Payment } from './finance.js';
import { MixColor } from './color.js';
import { call } from './test-utils.js';

describe('math functions', () => {
	it('Pow raises, null on overflow or bad input', () => {
		expect(call(Pow, { base: 2, exponent: 10 })).toBe(1024);
		expect(call(Pow, { base: 1.05, exponent: 0 })).toBe(1);
		expect(call(Pow, { base: '3', exponent: 2 })).toBe(9);
		expect(call(Pow, { base: 10, exponent: 400 })).toBeNull();
		expect(call(Pow, { base: -8, exponent: 0.5 })).toBeNull();
		expect(call(Pow, { base: 'x', exponent: 2 })).toBeNull();
		expect(call(Pow, {})).toBeNull();
	});

	it('Sqrt is null for negatives and bad input', () => {
		expect(call(Sqrt, { number: 16 })).toBe(4);
		expect(call(Sqrt, { number: 0 })).toBe(0);
		expect(call(Sqrt, { number: -1 })).toBeNull();
		expect(call(Sqrt, { number: null })).toBeNull();
	});

	it('Clamp keeps a number in range, with min and max either way round', () => {
		expect(call(Clamp, { number: 15, min: 0, max: 10 })).toBe(10);
		expect(call(Clamp, { number: -5, min: 0, max: 10 })).toBe(0);
		expect(call(Clamp, { number: 5, min: 10, max: 0 })).toBe(5);
		expect(call(Clamp, { number: 'a', min: 0, max: 1 })).toBeNull();
	});

	it('Percent is part of total in percent, 0 for a zero total', () => {
		expect(call(Percent, { part: 3, total: 4 })).toBe(75);
		expect(call(Percent, { part: 3, total: 0 })).toBe(0);
		expect(call(Percent, { part: 'x', total: 4 })).toBeNull();
	});

	it('Lerp interpolates and extrapolates', () => {
		expect(call(Lerp, { a: 10, b: 20, t: 0.25 })).toBe(12.5);
		expect(call(Lerp, { a: 0, b: 10, t: 2 })).toBe(20);
		expect(call(Lerp, { a: 0, b: 10, t: undefined })).toBeNull();
	});

	it('Change is the percent change, null from zero', () => {
		expect(call(Change, { current: 120, previous: 100 })).toBe(20);
		expect(call(Change, { current: -50, previous: -100 })).toBe(50);
		expect(call(Change, { current: 5, previous: 0 })).toBeNull();
		expect(call(Change, { current: [], previous: 1 })).toBeNull();
	});

	it('Convert converts within a kind, and temperatures', () => {
		expect(call(Convert, { value: 1, from: 'km', to: 'm' })).toBe(1000);
		expect(call(Convert, { value: 1, from: 'mi', to: 'KM' })).toBeCloseTo(1.609344);
		expect(call(Convert, { value: 100, from: 'c', to: 'f' })).toBeCloseTo(212);
		expect(call(Convert, { value: 0, from: 'k', to: 'c' })).toBeCloseTo(-273.15);
		expect(call(Convert, { value: 2, from: 'cup', to: 'ml' })).toBeCloseTo(473.18, 1);
		expect(call(Convert, { value: 1, from: 'kg', to: 'm' })).toBeNull();
		expect(call(Convert, { value: 1, from: 'parsec', to: 'm' })).toBeNull();
		expect(call(Convert, { value: 1, from: 'constructor', to: 'constructor' })).toBeNull();
		expect(call(Convert, { value: 1, from: 3, to: 'm' })).toBeNull();
	});
});

describe('finance functions', () => {
	it('Payment is the annuity payment per period', () => {
		// €200k over 25 years at 3.5% a year.
		expect(call(Payment, { principal: 200000, rate: 3.5 / 12, periods: 300 })).toBeCloseTo(1001, 0);
		expect(call(Payment, { principal: 1200, rate: 0, periods: 12 })).toBe(100);
		expect(call(Payment, { principal: 1200, rate: 5, periods: 0 })).toBeNull();
		expect(call(Payment, { principal: 'x', rate: 5, periods: 12 })).toBeNull();
	});

	it('Allocate splits so the parts add up exactly', () => {
		expect(call(Allocate, { total: 100, weights: [1, 1, 1] })).toEqual([33.34, 33.33, 33.33]);
		expect(call(Allocate, { total: 10, weights: [1, 3], decimals: 0 })).toEqual([3, 7]);
		expect(call(Allocate, { total: -1, weights: [1, 1] })).toEqual([-0.5, -0.5]);
		expect(call(Allocate, { total: -1, weights: [0, 1] })).toEqual([0, -1]);
		expect(call(Allocate, { total: 5, weights: [0, 0] })).toEqual([0, 0]);
		expect(call(Allocate, { total: 5, weights: [] })).toEqual([]);
		expect(call(Allocate, { total: 5, weights: [1, -1] })).toEqual([]);
		expect(call(Allocate, { total: 5, weights: 'abc' })).toEqual([]);
	});
});

describe('color functions', () => {
	it('MixColor mixes hex colors, clamping t', () => {
		expect(call(MixColor, { from: '#000000', to: '#ffffff', t: 0.5 })).toBe('#808080');
		expect(call(MixColor, { from: '#fff', to: '0285ff', t: 1 })).toBe('#0285ff');
		expect(call(MixColor, { from: '#ff0000', to: '#0000ff', t: -3 })).toBe('#ff0000');
		expect(call(MixColor, { from: 'red', to: '#0000ff', t: 0.5 })).toBeNull();
		expect(call(MixColor, { from: 1, to: '#0000ff', t: 0.5 })).toBeNull();
	});
});
