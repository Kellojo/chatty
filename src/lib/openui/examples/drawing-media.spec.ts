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
import { drawingMediaComponents, drawingMediaGroups } from '../defs/drawing-media.js';
import { drawingMediaExamples } from './drawing-media.js';

// The shared library plus this group, as it will be once the group is merged in.
const library = createLibrary({
	components: [...Object.values(openuiLibrary.components), ...drawingMediaComponents],
	componentGroups: [...(openuiLibrary.componentGroups ?? []), ...drawingMediaGroups],
	functions: Object.values(openuiLibrary.functions ?? {}),
	root: OPENUI_ROOT
});
const schema = library.toJSONSchema();
const functions = Object.fromEntries(
	Object.entries(schema.functions ?? {}).map(([name, s]) => [
		name,
		{ ...s, fn: library.functions![name].fn }
	])
);

describe('Drawing and Media examples', () => {
	it('covers every component of the group', () => {
		const used = new Set(drawingMediaExamples.flatMap((e) => e.program.match(/\b[A-Z]\w*(?=\()/g)));
		for (const { name } of drawingMediaComponents) expect(used, name).toContain(name);
		expect(drawingMediaGroups.flatMap((g) => g.components).sort()).toEqual(
			drawingMediaComponents.map((c) => c.name).sort()
		);
	});

	for (const example of drawingMediaExamples) {
		it(`parses and evaluates "${example.name}" without errors`, () => {
			const result = createParser(schema, OPENUI_ROOT).parse(example.program);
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
					reportError: (message) =>
						errors.push({ source: 'runtime', code: 'runtime-error', message })
				},
				library: library as unknown as Library,
				store,
				errors
			});
			expect(root?.typeName).toBe('Col');
			expect(errors).toEqual([]);
		});
	}

	it('prints short signatures for the prompt', () => {
		const prompt = library.prompt();
		expect(prompt).toContain('Svg(');
		expect(prompt).toContain('HtmlView(');
	});
});
