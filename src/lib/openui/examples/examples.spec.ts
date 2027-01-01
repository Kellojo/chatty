import { describe, expect, it } from 'vitest';
import {
	createParser,
	createStore,
	evaluateRoot,
	type Library,
	type OpenUIError
} from '@openuidev/lang-core';
import { OPENUI_ROOT, openuiLibrary } from '../library.js';
import { findToolResult, resolveToolReference } from '../tool-results.js';
import { compositionExamples } from './compositions.js';
import { coreExamples } from './core.js';
import { widgetExamples, widgetToolResults } from './widgets.js';

const CORE = [
	'Col',
	'Row',
	'Grid',
	'Card',
	'Divider',
	'Title',
	'Text',
	'Caption',
	'Badge',
	'Stat',
	'List',
	'ListItem',
	'Checklist',
	'Table',
	'Link',
	'Chart',
	'Button',
	'Slider',
	'Select',
	'Input',
	'Checkbox'
];
const WIDGETS = [
	'Weather',
	'Clock',
	'Calc',
	'Memory',
	'Agent',
	'Chats',
	'Links',
	'Map',
	'Events',
	'Email',
	'Flights',
	'Todos',
	'Mealplan',
	'File'
];

const schema = openuiLibrary.toJSONSchema();
const scope = { parts: widgetToolResults };
const functions = {
	...Object.fromEntries(
		Object.entries(schema.functions ?? {}).map(([name, s]) => [
			name,
			{ ...s, fn: openuiLibrary.functions[name].fn }
		])
	),
	// As the renderer does, against the gallery's tool calls.
	Tool: {
		...schema.functions!.Tool,
		fn: (args: unknown) =>
			resolveToolReference({ scope, streaming: false }, args as { name: string; n?: number | null })
	}
};

const all = [
	...coreExamples.map((e) => ['core', e] as const),
	...widgetExamples.map((e) => ['widgets', e] as const),
	...compositionExamples.map((e) => ['compositions', e] as const)
];

const uses = (program: string, name: string) => new RegExp(`\\b${name}\\(`).test(program);

describe('gallery examples', () => {
	it('cover every core component and widget', () => {
		expect(Object.keys(openuiLibrary.components)).toEqual(expect.arrayContaining(CORE));
		for (const name of CORE) {
			expect(
				coreExamples.some((e) => uses(e.program, name)),
				name
			).toBe(true);
		}
		for (const name of WIDGETS) {
			expect(
				widgetExamples.some((e) => uses(e.program, name)),
				name
			).toBe(true);
		}
	});

	it('have unique names within each file', () => {
		for (const list of [coreExamples, widgetExamples, compositionExamples]) {
			const names = list.map((e) => e.name);
			expect(new Set(names).size).toBe(names.length);
		}
	});

	it('find a result in widgetToolResults for every @Tool they use', () => {
		const refs = all.flatMap(([, e]) =>
			[...e.program.matchAll(/@Tool\("([^"]+)"(?:,\s*(\d+))?\)/g)].map((m) => ({
				name: m[1],
				n: m[2] ? Number(m[2]) : undefined
			}))
		);
		expect(refs.length).toBeGreaterThan(0);
		for (const { name, n } of refs) {
			expect(findToolResult(scope, name, n), name).toBeDefined();
		}
	});

	it.each(all.map(([file, e]) => [`${file}: ${e.name}`, e.program]))(
		'%s parses and evaluates without errors',
		(_, program) => {
			expect(program.startsWith('root = Col([')).toBe(true);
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
				library: openuiLibrary as unknown as Library,
				store,
				errors
			});
			expect(root?.typeName).toBe('Col');
			expect(errors).toEqual([]);
		}
	);
});
