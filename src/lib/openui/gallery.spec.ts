import { describe, expect, it } from 'vitest';
import {
	createParser,
	createStore,
	evaluateRoot,
	type Library,
	type OpenUIError
} from '@openuidev/lang-core';
import { OPENUI_ROOT, openuiLibrary } from './library.js';
import {
	COMPONENT_EXAMPLES,
	COMPOSITION_EXAMPLES,
	GALLERY_FUNCTION_GROUPS,
	GALLERY_FUNCTIONS,
	GALLERY_GROUPS,
	evaluateExpression,
	formatValue,
	signatureSegments
} from './gallery.js';
import {
	OURS_ONLY_COMPONENTS,
	OURS_ONLY_FUNCTIONS,
	REFERENCE_COMPONENTS,
	REFERENCE_FUNCTION_COUNT
} from './examples/reference.js';
import { LANG_CORE_BUILTINS } from './examples/functions.js';

const schema = openuiLibrary.toJSONSchema();
describe('Interactive UI gallery', () => {
	describe('every example program', () => {
		const all = [...COMPONENT_EXAMPLES, ...COMPOSITION_EXAMPLES];

		it.each(all.map((e) => [`${e.group}: ${e.name}`, e.program]))(
			'%s parses and evaluates against the library',
			(_, program) => {
				const result = createParser(schema, OPENUI_ROOT).parse(program);
				expect(result.meta.errors).toEqual([]);
				expect(result.meta.unresolved).toEqual([]);
				expect(result.meta.orphaned).toEqual([]);

				const store = createStore();
				store.initialize(result.stateDeclarations, {});
				const errors: OpenUIError[] = [];
				const root = evaluateRoot(result, {
					ctx: {
						getState: (name) => store.get(name),
						resolveRef: () => null,
						functions: GALLERY_FUNCTIONS,
						actions: schema.actions,
						reportError: (message) =>
							errors.push({ source: 'runtime', code: 'runtime-error', message })
					},
					library: openuiLibrary as unknown as Library,
					store,
					errors
				});
				expect(root?.typeName).toBe(OPENUI_ROOT);
				expect(errors).toEqual([]);
			}
		);
	});

	it('lists every component once, under a group, with a unique anchor per example', () => {
		const listed = GALLERY_GROUPS.flatMap((g) => g.components.map((c) => c.name));
		expect([...listed].sort()).toEqual(Object.keys(openuiLibrary.components).sort());

		const ids = [
			...GALLERY_GROUPS.flatMap((g) => [...g.components.flatMap((c) => c.examples), ...g.more]).map(
				(e) => e.id
			),
			...COMPOSITION_EXAMPLES.map((e) => e.id)
		];
		expect(new Set(ids).size).toBe(ids.length);
		expect(ids.length).toBe(COMPONENT_EXAMPLES.length + COMPOSITION_EXAMPLES.length);
		expect(ids).toContain('c-Button-1');
		for (const id of ids) expect(id).toMatch(/^(c|comp)-[\w-]+$/);
	});

	it('gives every component a signature, a summary and a reach', () => {
		for (const c of GALLERY_GROUPS.flatMap((g) => g.components)) {
			expect(c.signature.startsWith(`${c.name}(`), c.name).toBe(true);
			expect(c.summary, c.name).not.toBe('');
			expect(c.reach, c.name).toMatch(/^(core|extra)$/);
		}
	});

	it('compares all 52 reference components, each built here', () => {
		expect(REFERENCE_COMPONENTS).toHaveLength(52);
		expect(new Set(REFERENCE_COMPONENTS.map((r) => r.name)).size).toBe(52);
		for (const r of [...REFERENCE_COMPONENTS, ...OURS_ONLY_COMPONENTS]) {
			expect(Object.keys(openuiLibrary.components), r.name).toContain(r.name);
		}
		for (const r of REFERENCE_COMPONENTS.filter((r) => r.status === 'adapted')) {
			expect(r.note, r.name).toBeTruthy();
		}
		// Every library component is either a reference one or ours.
		const known = new Set([...REFERENCE_COMPONENTS, ...OURS_ONLY_COMPONENTS].map((r) => r.name));
		for (const name of Object.keys(openuiLibrary.components)) expect(known, name).toContain(name);
	});

	it('lists every function, the reference ones plus ours, each with a working sample', () => {
		const listed = GALLERY_FUNCTION_GROUPS.flatMap((g) => g.functions);
		const ours = listed.filter((f) => !f.builtin).map((f) => f.name);
		expect([...ours].sort()).toEqual(Object.keys(openuiLibrary.functions).sort());
		expect(ours.length).toBe(REFERENCE_FUNCTION_COUNT + OURS_ONLY_FUNCTIONS.length);
		expect(listed.filter((f) => f.builtin)).toHaveLength(LANG_CORE_BUILTINS.length);

		for (const f of listed) {
			expect(f.example, f.name).toBeTruthy();
			const { value, error } = evaluateExpression(f.example!);
			expect(error, f.name).toBeNull();
			expect(value, f.name).not.toBeNull();
		}
	});

	it('evaluates a sample like a program would', () => {
		expect(evaluateExpression('@Pow(2, 10)')).toEqual({ value: 1024, error: null });
		expect(evaluateExpression('@Tool("get_weather").location.name').value).toBe('Lisbon');
		expect(evaluateExpression('@Tool("no_such_tool")').error).toMatch(/wasn’t called/);
		expect(evaluateExpression('@Range(').error).toBeTruthy();
		expect(formatValue({ a: [1, 1.234567] })).toBe('{"a":[1,1.2346]}');
	});

	it('lets a signature wrap between its arguments and inside long unions', () => {
		expect(signatureSegments('Img(src, size?: {w, h}, fit?: "a b"|"c")', 12)).toEqual([
			'Img(src, ',
			'size?:\u00a0{w,\u00a0h}, ',
			'fit?:\u00a0"a\u00a0b"|',
			'"c")'
		]);
	});
});
