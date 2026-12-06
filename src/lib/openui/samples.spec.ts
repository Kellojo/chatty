import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import {
	createParser,
	createStore,
	evaluateRoot,
	type Library,
	type OpenUIError
} from '@openuidev/lang-core';
import { OPENUI_ROOT, openuiLibrary } from './library.js';

const samples = async () => {
	const text = await readFile(new URL('./samples.md', import.meta.url), 'utf8');
	return [...text.matchAll(/```openui\r?\n([\s\S]*?)```/g)].map((m) => m[1]);
};

const schema = openuiLibrary.toJSONSchema();
const functions = Object.fromEntries(
	Object.entries(schema.functions ?? {}).map(([name, s]) => [
		name,
		{ ...s, fn: openuiLibrary.functions[name].fn }
	])
);

describe('OpenUI samples', () => {
	it('parse and evaluate without errors', async () => {
		const programs = await samples();
		expect(programs.length).toBeGreaterThanOrEqual(4);
		for (const program of programs) {
			const result = createParser(schema, OPENUI_ROOT).parse(program);
			expect(result.meta.errors, program).toEqual([]);
			expect(result.meta.orphaned, program).toEqual([]);
			expect(result.meta.unresolved, program).toEqual([]);

			const store = createStore();
			store.initialize(result.stateDeclarations, {});
			const errors: OpenUIError[] = [];
			const root = evaluateRoot(result, {
				ctx: {
					getState: (name) => store.get(name),
					resolveRef: () => null,
					functions,
					reportError: (message) =>
						errors.push({ source: 'runtime', code: 'runtime-error', message })
				},
				library: openuiLibrary as unknown as Library,
				store,
				errors
			});
			expect(root?.typeName, program).toBe('Col');
			expect(errors, program).toEqual([]);
		}
	});

	it('computes the mortgage payment with @Pow and formats it with @Format', async () => {
		const [mortgage] = await samples();
		const result = createParser(schema, OPENUI_ROOT).parse(mortgage);
		const store = createStore();
		store.initialize(result.stateDeclarations, {});
		const root = evaluateRoot(result, {
			ctx: { getState: (name) => store.get(name), resolveRef: () => null, functions },
			library: openuiLibrary as unknown as Library,
			store
		});
		// €200k over 25 years at 3.5%: about €1,001 a month, with the locale's separator.
		const formatted = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 }).format(1001);
		expect(JSON.stringify(root)).toContain(`"€${formatted}"`);
	});
});
