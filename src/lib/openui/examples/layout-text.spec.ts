import { describe, expect, it } from 'vitest';
import { createLibrary, createParser } from '@openuidev/lang-core';
import { OPENUI_ROOT, openuiLibrary } from '../library.js';
import { ICON_NAMES, layoutTextComponents, layoutTextGroups } from '../defs/layout-text.js';
import { layoutTextExamples } from './layout-text.js';

// The shared library plus this group, until the group joins it.
const library = createLibrary({
	components: [
		...Object.values(openuiLibrary.components).filter(
			(c) => !layoutTextComponents.some((own) => own.name === c.name)
		),
		...layoutTextComponents
	],
	functions: Object.values(openuiLibrary.functions),
	root: OPENUI_ROOT
});
const parser = createParser(library.toJSONSchema(), OPENUI_ROOT);

describe('layout & text examples', () => {
	it('cover every component of the group', () => {
		const shown = new Set(layoutTextExamples.map((e) => e.name.split(' ')[0]));
		for (const { name } of layoutTextComponents) expect(shown, name).toContain(name);
		const grouped = layoutTextGroups.flatMap((g) => g.components).sort();
		expect(grouped).toEqual(layoutTextComponents.map((c) => c.name).sort());
	});

	it.each(layoutTextExamples.map((e) => [e.name, e.program]))('%s parses cleanly', (_, program) => {
		const result = parser.parse(program);
		expect(result.meta.errors).toEqual([]);
		expect(result.meta.unresolved).toEqual([]);
		expect(result.meta.orphaned).toEqual([]);
		expect(result.root?.typeName).toBe('Col');
	});

	it('lists each icon name once, in lucide kebab-case', () => {
		expect(new Set(ICON_NAMES).size).toBe(ICON_NAMES.length);
		for (const name of ICON_NAMES) expect(name).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
	});
});
