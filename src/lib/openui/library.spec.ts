import { describe, expect, it } from 'vitest';
import {
	createParser,
	createStore,
	evaluateRoot,
	type Library,
	type OpenUIError
} from '@openuidev/lang-core';
import {
	ESSENTIAL_FUNCTIONS,
	OPENUI_FUNCTION_GROUPS,
	OPENUI_ROOT,
	openuiLibrary,
	openuiLibraryFor
} from './library.js';

/** The functions of the reference library (`@openuidev/intelligent-ui-library`). */
const REFERENCE = `AddDays AddMonths Allocate Append Between Bucket Capitalize Change Chunk Clamp
Concat Convert Cumulative DaysBetween Default Duration Find Flatten Format FormatDate GroupBy
Histogram Includes IndexOf Join Lerp Lower MixColor MonthsBetween MovingAvg Now Pad Payment
Percent Pick Pivot Plural Pow Prepend Random Range Remove RemoveAt Replace Reverse Shuffle
Slice Split Sqrt StartOf Stats Take Today Toggle Top Trim Unique Update Upper`.split(/\s+/);

const schema = openuiLibrary.toJSONSchema();
const functions = Object.fromEntries(
	Object.entries(schema.functions ?? {}).map(([name, s]) => [
		name,
		{ ...s, fn: openuiLibrary.functions[name].fn }
	])
);

/** Parses and evaluates a program with the full (renderer's) library. */
function run(program: string) {
	const result = createParser(schema, OPENUI_ROOT).parse(program);
	const store = createStore();
	store.initialize(result.stateDeclarations, {});
	const errors: OpenUIError[] = [];
	const root = evaluateRoot(result, {
		ctx: {
			getState: (name) => store.get(name),
			resolveRef: () => null,
			functions,
			reportError: (message) => errors.push({ source: 'runtime', code: 'runtime-error', message })
		},
		library: openuiLibrary as unknown as Library,
		store,
		errors
	});
	return { result, root, errors };
}

describe('OpenUI library', () => {
	it('has every function of the reference library, and @Tool', () => {
		expect(REFERENCE).toHaveLength(59);
		const names = Object.keys(openuiLibrary.functions);
		for (const name of [...REFERENCE, 'Tool']) expect(names, name).toContain(name);
		// Each is listed in exactly one prompt group (Tool has its own line).
		const grouped = OPENUI_FUNCTION_GROUPS.flatMap((g) => g.functions);
		expect(grouped.toSorted()).toEqual(names.filter((n) => n !== 'Tool').toSorted());
	});

	it('tells the essential tier only the essential functions', () => {
		const essential = openuiLibraryFor(['get_weather']);
		expect(Object.keys(essential.functions).toSorted()).toEqual(
			[...ESSENTIAL_FUNCTIONS].toSorted()
		);
		expect(Object.keys(openuiLibraryFor().functions)).not.toContain('Tool');
		const full = openuiLibraryFor(['get_weather'], { tier: 'full' });
		expect(Object.keys(full.functions)).toEqual(
			expect.arrayContaining(['GroupBy', 'Random', 'Tool'])
		);
	});

	it('keeps tool gating in both tiers and reuses built libraries', () => {
		expect(openuiLibraryFor([], { tier: 'full' }).components).not.toHaveProperty('Weather');
		expect(openuiLibraryFor(['get_weather'], { tier: 'full' }).components).toHaveProperty(
			'Weather'
		);
		expect(openuiLibraryFor([], { tier: 'full' })).toBe(openuiLibraryFor([], { tier: 'full' }));
		expect(openuiLibraryFor()).not.toBe(openuiLibraryFor([], { tier: 'full' }));
	});

	it('lists @Tool next to search_places, for Map', () => {
		expect(Object.keys(openuiLibraryFor(['search_places']).functions)).toContain('Tool');
		expect(openuiLibraryFor(['search_places'])).not.toBe(openuiLibraryFor());
	});

	it('takes @Tool for a Map’s markers, and a route flag', () => {
		const { result, root, errors } = run(
			`root = Col([Map(@Tool("search_places")), Map(@Tool("search_places", 2), "Day 1", true)])`
		);
		expect(result.meta.errors).toEqual([]);
		// The bare resolver finds nothing; the renderer's resolves the reply's calls.
		expect(errors).toEqual([]);
		const json = JSON.stringify(root);
		expect(json).toContain('"title":"Day 1"');
		expect(json).toContain('"route":true');
	});

	it('renders full-tier functions whatever the prompt tier', () => {
		const { result, root, errors } = run(`root = Col([table, total, when])
rows = [{r: "N", v: 2}, {r: "S", v: 3}, {r: "N", v: 4}]
groups = @GroupBy(rows, "r", "v")
table = Table(["Region", "Total"], @Each(groups, "g", [g.key, g.value]))
total = Text(@Upper(@Join(@Unique(rows.r), " & ")) + " " + @Format(@Sqrt(16), 1))
when = Caption(@FormatDate(@AddDays("2026-12-05", 2), "iso"))`);
		expect(result.meta.errors).toEqual([]);
		expect(errors).toEqual([]);
		const json = JSON.stringify(root);
		expect(json).toContain('[["N",6],["S",3]]');
		expect(json).toContain('N & S');
		expect(json).toContain('2026-12-07');
	});

	it('turns bad arguments into null, not a crash', () => {
		const { root } = run(
			`root = Col([Text(@Default(@Sqrt(0 - 1), "none")), Text(@FormatDate("soon"))])`
		);
		expect(JSON.stringify(root)).toContain('"none"');
	});
});
