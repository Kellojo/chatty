/**
 * The functions whose result isn't fixed by their arguments: @Random, @Pick,
 * @Shuffle (chance) and @Now, @Today (the clock).
 *
 * The renderer evaluates a program again on every `$variable` change and every
 * streamed chunk, so a plain `Math.random()` or `new Date()` would make a
 * displayed value jump each time the user moves a slider. Instead the
 * functions take their chance and time from an `Entropy`:
 *
 * - While rendering, the renderer passes a `frozenEntropy()`, made once per
 *   program instance: the time is the moment it was made, and each call's
 *   numbers come from a seeded generator keyed by the call (function and
 *   arguments) and by how many times that same call came up in this pass. So
 *   the same program shows the same values on every re-evaluation, and two
 *   identical `@Random(1, 6, true)` calls still get their own values.
 * - In a Button's `@Set($roll, @Random(1, 6, true))`, which the renderer
 *   evaluates once per click, it passes `liveEntropy`: every click draws anew
 *   and `@Now()` is the moment of the click.
 *
 * A reload makes a new instance, so rendered draws (not saved `$variables`)
 * may differ after one.
 */
import { defineFunction, type DefinedFunction } from '@openuidev/lang-core';
import { z } from 'zod';
import { anyList, toList, toNum } from './helpers.js';

export interface Entropy {
	/** Uniform numbers in [0, 1) for one call; `key` names the call (function and arguments). */
	stream(key: string): () => number;
	now(): Date;
}

/** Fresh chance and the current time on every call: for actions, which run once per click. */
export const liveEntropy: Entropy = { stream: () => Math.random, now: () => new Date() };

/** 32-bit FNV-1a hash of a string. */
function hash(text: string): number {
	let h = 0x811c9dc5;
	for (let i = 0; i < text.length; i++) {
		h ^= text.charCodeAt(i);
		h = Math.imul(h, 0x01000193);
	}
	return h >>> 0;
}

/** mulberry32: a small, fast seeded generator of uniform numbers in [0, 1). */
function mulberry32(seed: number): () => number {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

export interface FrozenEntropy extends Entropy {
	/** Starts an evaluation pass: the nth identical call gets the same numbers as last pass. */
	beginPass(): void;
}

/** Stable chance and time for one rendered program instance; see the module comment. */
export function frozenEntropy(
	seed: number = Math.floor(Math.random() * 2 ** 32),
	at: Date = new Date()
): FrozenEntropy {
	let seen = new Map<string, number>();
	const time = new Date(at.getTime());
	return {
		beginPass: () => {
			seen = new Map();
		},
		stream: (key) => {
			const n = seen.get(key) ?? 0;
			seen.set(key, n + 1);
			return mulberry32(hash(`${seed}|${key}|${n}`));
		},
		now: () => new Date(time.getTime())
	};
}

/** A call's key: its name and arguments (unserializable ones share a key). */
function callKey(name: string, args: unknown): string {
	try {
		return `${name}:${JSON.stringify(args)}`;
	} catch {
		return `${name}:?`;
	}
}

const two = (n: number) => String(n).padStart(2, '0');

/** The five functions, drawing from `entropy`. */
export function volatileFunctions(entropy: Entropy): DefinedFunction[] {
	return [
		defineFunction({
			name: 'Random',
			description: 'integer: whole, max included',
			params: z.object({ min: z.number(), max: z.number(), integer: z.boolean().optional() }),
			returns: z.number().nullable(),
			fn: ({ min, max, integer }) => {
				const [a, b] = [toNum(min), toNum(max)];
				if (a === null || b === null) return null;
				const [lo, hi] = [Math.min(a, b), Math.max(a, b)];
				const r = entropy.stream(callKey('Random', [lo, hi, !!integer]))();
				if (!integer) return lo + r * (hi - lo);
				const [first, last] = [Math.ceil(lo), Math.floor(hi)];
				return first > last ? null : first + Math.floor(r * (last - first + 1));
			}
		}),
		defineFunction({
			name: 'Pick',
			description: 'random item; null if empty',
			params: z.object({ list: anyList() }),
			fn: ({ list }): unknown => {
				const l = toList(list);
				return l.length ? l[Math.floor(entropy.stream(callKey('Pick', l))() * l.length)] : null;
			}
		}),
		defineFunction({
			name: 'Shuffle',
			description: '',
			params: z.object({ list: anyList() }),
			returns: anyList(),
			fn: ({ list }) => {
				const out = [...toList(list)];
				const next = entropy.stream(callKey('Shuffle', out));
				for (let i = out.length - 1; i > 0; i--) {
					const j = Math.floor(next() * (i + 1));
					[out[i], out[j]] = [out[j], out[i]];
				}
				return out;
			}
		}),
		defineFunction({
			name: 'Now',
			description: 'ISO date-time',
			params: z.object({}),
			returns: z.string(),
			fn: () => entropy.now().toISOString()
		}),
		defineFunction({
			name: 'Today',
			description: 'YYYY-MM-DD, local',
			params: z.object({}),
			returns: z.string(),
			fn: () => {
				const d = entropy.now();
				return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
			}
		})
	];
}

/** Name → fn of the five functions on `entropy`: what the renderer swaps into its evaluation. */
export function volatileRuntime(entropy: Entropy): Record<string, DefinedFunction['fn']> {
	return Object.fromEntries(volatileFunctions(entropy).map((f) => [f.name, f.fn]));
}
