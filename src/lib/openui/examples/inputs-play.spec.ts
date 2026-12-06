import { describe, expect, it } from 'vitest';
import {
	createLibrary,
	createParser,
	createStore,
	evaluateRoot,
	type Library,
	type OpenUIError
} from '@openuidev/lang-core';
import { OPENUI_ROOT, openuiLibrary } from '../library.js';
import { inputsPlayComponents, inputsPlayGroups } from '../defs/inputs-play.js';
import { inputsPlayExamples } from './inputs-play.js';

// The shared library plus this group, as it will be once the group joins it.
const library = createLibrary({
	components: [...Object.values(openuiLibrary.components), ...inputsPlayComponents],
	componentGroups: [...(openuiLibrary.componentGroups ?? []), ...inputsPlayGroups],
	functions: Object.values(openuiLibrary.functions),
	root: OPENUI_ROOT
});
const schema = library.toJSONSchema();
const functions = Object.fromEntries(
	Object.entries(schema.functions ?? {}).map(([name, s]) => [
		name,
		{ ...s, fn: library.functions[name].fn }
	])
);

describe('inputs and play examples', () => {
	it('cover every component of the group', () => {
		const names = inputsPlayComponents.map((c) => c.name);
		expect(inputsPlayGroups.flatMap((g) => g.components).sort()).toEqual([...names].sort());
		for (const name of names) {
			expect(
				inputsPlayExamples.some((e) => new RegExp(`\\b${name}\\(`).test(e.program)),
				name
			).toBe(true);
		}
	});

	it.each(inputsPlayExamples.map((e) => [e.name, e.program]))(
		'%s parses and evaluates without errors',
		(_, program) => {
			const result = createParser(schema, OPENUI_ROOT).parse(program);
			expect(result.meta.errors).toEqual([]);
			expect(result.meta.orphaned).toEqual([]);
			expect(result.meta.unresolved).toEqual([]);

			const store = createStore();
			store.initialize(result.stateDeclarations, {});
			const errors: OpenUIError[] = [];
			const root = evaluateRoot(result, {
				ctx: {
					getState: (name) => store.get(name),
					resolveRef: () => null,
					functions,
					actions: schema.actions,
					reportError: (message) =>
						errors.push({ source: 'runtime', code: 'runtime-error', message })
				},
				library: library as unknown as Library,
				store,
				errors
			});
			expect(root?.typeName).toBe('Col');
			expect(errors).toEqual([]);
		}
	);

	it('lists the new components in the prompt with short descriptions', () => {
		const prompt = library.prompt();
		for (const c of inputsPlayComponents) {
			expect(prompt).toContain(`${c.name}(`);
			expect(c.description.length, c.name).toBeLessThanOrEqual(70);
		}
	});
});
