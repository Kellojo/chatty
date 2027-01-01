import { describe, expect, it } from 'vitest';
import fsp from 'node:fs/promises';
import path from 'node:path';
import {
	createParser,
	createStore,
	evaluateRoot,
	type Library,
	type OpenUIError
} from '@openuidev/lang-core';
import { OPENUI_ROOT, openuiComponentReach, openuiLibrary } from '$lib/openui/library.js';
import { parseFrontmatter } from '../frontmatter.js';
import { parseSkillFrontmatter } from '../skills/scanner.js';
import { openuiPrompt } from './openui.js';
import { OPENUI_BASICS_REFERENCE, OPENUI_SKILL_NAME, openuiSkillFiles } from './openui-skill.js';

const DIR = path.resolve('skills/defaults', OPENUI_SKILL_NAME);
const files = openuiSkillFiles();
const skill = files['skill.md'];

/** Every file under `dir`, as POSIX paths relative to it. */
async function committedFiles(dir: string): Promise<Record<string, string>> {
	const out: Record<string, string> = {};
	for (const rel of await fsp.readdir(dir, { recursive: true }).catch(() => [] as string[])) {
		const abs = path.join(dir, rel);
		if (!(await fsp.stat(abs)).isFile()) continue;
		out[rel.replaceAll('\\', '/')] = (await fsp.readFile(abs, 'utf8')).replace(/\r\n/g, '\n');
	}
	return out;
}

describe('interactive-ui-extras skill', () => {
	it('matches the committed files (UPDATE_OPENUI_SKILL=1 rewrites them)', async () => {
		if (process.env.UPDATE_OPENUI_SKILL === '1') {
			await fsp.rm(DIR, { recursive: true, force: true });
			for (const [rel, content] of Object.entries(files)) {
				await fsp.mkdir(path.dirname(path.join(DIR, rel)), { recursive: true });
				await fsp.writeFile(path.join(DIR, rel), content);
			}
		}
		expect(await committedFiles(DIR)).toEqual(files);
	});

	it('has valid frontmatter and a short description', () => {
		const { data, content } = parseFrontmatter(skill);
		const fm = parseSkillFrontmatter(data);
		expect(fm.name).toBe(OPENUI_SKILL_NAME);
		expect(fm.source).toBe('bundled');
		expect(fm.description.length).toBeLessThanOrEqual(300);
		expect(fm.description).toContain('```openui');
		expect(content).toContain('read_skill_reference');
	});

	it('lists every component the prompt leaves out, and no core one', () => {
		const listed = new Set([...skill.matchAll(/^(\w+)\(/gm)].map((m) => m[1]));
		const extras = Object.keys(openuiLibrary.toSpec().components).filter(
			(n) => openuiComponentReach(n) === 'extra'
		);
		expect(extras.length).toBeGreaterThan(0);
		expect([...listed].sort()).toEqual(extras.sort());
	});

	it('lists the non-core functions and every reference file', () => {
		for (const fn of ['@Payment(', '@FormatDate(', '@Plural(', '@MixColor(', '@Random(']) {
			expect(skill).toContain(fn);
		}
		expect(skill).not.toContain('@Range(');
		const refs = Object.keys(files).filter((f) => f.startsWith('references/'));
		expect(refs.length).toBeGreaterThan(0);
		for (const ref of refs) expect(skill).toContain(ref);
	});

	it('teaches the core syntax and components to models without the prompt section', () => {
		expect(files[OPENUI_BASICS_REFERENCE]).toContain(openuiPrompt());
	});

	it('keeps skill.md compact', () => {
		// Loaded into the conversation whole; it is the extra listing plus a few lines.
		expect(skill.length).toBeLessThan(12000);
	});

	const schema = openuiLibrary.toJSONSchema();
	const functions = Object.fromEntries(
		Object.entries(schema.functions ?? {}).map(([name, s]) => [
			name,
			{ ...s, fn: openuiLibrary.functions[name].fn }
		])
	);
	for (const [rel, content] of Object.entries(files)) {
		if (!rel.startsWith('references/')) continue;
		const programs = [...content.matchAll(/```openui\n([\s\S]*?)\n```/g)].map((m) => m[1]);

		it(`${rel} has 2–4 examples that parse and evaluate without errors`, () => {
			expect(programs.length).toBeGreaterThanOrEqual(2);
			expect(programs.length).toBeLessThanOrEqual(4);
			for (const program of programs) {
				const result = createParser(schema, OPENUI_ROOT).parse(program);
				expect(result.meta.errors).toEqual([]);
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
					library: openuiLibrary as unknown as Library,
					store,
					errors
				});
				expect(root?.typeName).toBe(OPENUI_ROOT);
				expect(errors).toEqual([]);
			}
		});
	}
});
