import { describe, expect, it } from 'vitest';
import { createParser } from '@openuidev/lang-core';
import {
	CORE_FUNCTIONS,
	OPENUI_FUNCTION_GROUPS,
	OPENUI_ROOT,
	openuiLibrary
} from '$lib/openui/library.js';
import { OPENUI_EXAMPLE, openuiFunctionGroupLines, openuiPrompt } from './openui.js';

/** Tools that unlock every gated widget. */
const EVERY_GATE = [
	'fs_write',
	'list_recipes',
	'list_tasks',
	'get_weather',
	'now',
	'calculate',
	'create_concept',
	'get_agent',
	'search_chats',
	'web_search'
];

/** The component names the prompt's signature list mentions. */
const components = (prompt: string) => [...prompt.matchAll(/^(\w+)\(/gm)].map((m) => m[1]);

describe('openuiPrompt', () => {
	it('teaches openui-lang in ```openui fences inside markdown answers', () => {
		const prompt = openuiPrompt();
		expect(prompt).toContain('```openui');
		expect(prompt).toContain('Never restate the prose in UI');
		expect(prompt).toContain('never a patch');
		expect(prompt).toContain('$binding<number>');
		for (const fn of ['@Each(', '@Set(', '@Reset(', '@ToAssistant(', '@OpenUrl(', '@Range(']) {
			expect(prompt).toContain(fn);
		}
	});

	it('leaves out what lang-core writes for other setups', () => {
		const prompt = openuiPrompt(['web_search', 'get_weather']);
		// A pure openui-lang answer, inline/edit mode, Query/Mutation tools, streaming advice.
		for (const text of ['ENTIRE response', 'Inline Mode', 'Edit Mode', 'Query(', 'Mutation(']) {
			expect(prompt).not.toContain(text);
		}
		expect(prompt).not.toMatch(/hoisting|streaming/i);
	});

	it('spells out shared prop types once', () => {
		const prompt = openuiPrompt();
		expect(prompt).toContain('Badge(text, tone?: Tone)');
		expect(prompt.match(/"success"/g)).toHaveLength(1);
		expect(prompt).toContain('Col(children: Component[], gap?: Gap)');
		// Gap's values once, on its own line (Image's radius has its own "lg").
		const lg = prompt.split('\n').filter((l) => l.includes('"lg"') && !l.startsWith('Image('));
		expect(lg).toEqual(['Gap: "sm"|"md"|"lg"']);
	});

	it('writes compact signatures', () => {
		const prompt = openuiPrompt(['get_weather', 'web_search']);
		expect(prompt).toContain('untyped = string');
		expect(prompt).toContain('Link(text, url)');
		expect(prompt).toContain('Weather(data: object)');
		expect(prompt).toContain('action?: Action,');
		expect(prompt).not.toMatch(/: string[,)}]|Record<|ActionExpression/);
	});

	it('lists the components that need no tools', () => {
		const names = components(openuiPrompt());
		for (const name of ['Col', 'Card', 'Chart', 'Slider', 'Map', 'Events']) {
			expect(names).toContain(name);
		}
		for (const name of ['Weather', 'Clock', 'Calc', 'Memory', 'Agent', 'Chats', 'Links']) {
			expect(names).not.toContain(name);
		}
		expect(names).not.toContain('Todos');
		expect(names).not.toContain('Mealplan');
		expect(names).not.toContain('File');
	});

	it('lists tool-fed widgets next to their tools', () => {
		expect(components(openuiPrompt(['get_weather']))).toContain('Weather');
		expect(components(openuiPrompt(['now']))).toContain('Clock');
		expect(components(openuiPrompt(['calculate']))).toContain('Calc');
		expect(components(openuiPrompt(['create_concept']))).toContain('Memory');
		expect(components(openuiPrompt(['get_agent']))).toContain('Agent');
		expect(components(openuiPrompt(['search_chats']))).toContain('Chats');
		expect(components(openuiPrompt(['web_search']))).toContain('Links');
		expect(components(openuiPrompt(['fetch']))).toContain('Links');
	});

	it('feeds tool widgets with @Tool references, listed only next to them', () => {
		expect(openuiPrompt()).not.toContain('@Tool(');
		expect(openuiPrompt(['web_search'])).not.toContain('@Tool(');
		const prompt = openuiPrompt(['get_weather']);
		expect(prompt).toContain(
			'@Tool(name, n?: number) — that tool’s latest result in this reply (n: its nth call), so call it first'
		);
		expect(prompt).toContain('Weather(data: object) — @Tool("get_weather")');
		expect(prompt).not.toContain('verbatim');
	});

	it('asks for small programs', () => {
		expect(openuiPrompt()).toContain(
			'`Card([children], "title")`, shallow nesting, each name defined once'
		);
	});

	it('lists Mealplan when a meal planner tool exists', () => {
		expect(components(openuiPrompt(['get_week_planned_recipes']))).toContain('Mealplan');
		expect(components(openuiPrompt(['add_to_plan', 'fetch']))).not.toContain('Mealplan');
	});

	it('lists Todos when a reminders or task tool exists', () => {
		expect(components(openuiPrompt(['apple__reminders']))).toContain('Todos');
		expect(components(openuiPrompt(['list_tasks']))).toContain('Todos');
		expect(components(openuiPrompt(['propose_coding_task', 'fetch']))).not.toContain('Todos');
	});

	it('lists File when the model can write workspace files', () => {
		expect(components(openuiPrompt(['fs_write']))).toContain('File');
		expect(components(openuiPrompt(['code_exec']))).toContain('File');
		expect(components(openuiPrompt(['browser_open']))).toContain('File');
		expect(components(openuiPrompt(['paperless_file']))).toContain('File');
		expect(components(openuiPrompt(['fs_read']))).not.toContain('File');
	});

	it('is stable for the same tools', () => {
		expect(openuiPrompt(['code_exec', 'list_recipes'])).toBe(
			openuiPrompt(['list_recipes', 'code_exec'])
		);
	});

	it('stays lean for local models', () => {
		const base = openuiPrompt([]).length;
		const all = openuiPrompt(EVERY_GATE).length;
		// Rough token estimate: ~4 characters per token.
		console.info(
			`OpenUI prompt: ${base} chars (~${Math.round(base / 4)} tokens) without tools, ` +
				`${all} chars (~${Math.round(all / 4)} tokens) with every gated widget`
		);
		expect(base).toBeLessThan(4_500);
		expect(all).toBeLessThan(5_650);
	});

	it('teaches only the core functions', () => {
		const prompt = openuiPrompt();
		for (const fn of ['@Range(', '@Pow(', '@Format(', '@Join(']) expect(prompt).toContain(fn);
		for (const fn of ['@GroupBy(', '@FormatDate(', '@Random(', '@Upper(']) {
			expect(prompt).not.toContain(fn);
		}
		expect(prompt).not.toContain('More functions:');
	});

	it('describes core functions on their own line, without return types', () => {
		const prompt = openuiPrompt();
		expect(prompt).toContain('- @Range(start: number, end: number, step?: number) — end excluded');
		expect(prompt).not.toMatch(/\) → (number|string|boolean|any|\{|\[|\()/);
		expect(prompt.match(/@Range\(/g)).toHaveLength(1);
	});

	it('lists every other function once, one line per theme, for the extras skill', () => {
		const lines = openuiFunctionGroupLines(openuiLibrary.toSpec().functions ?? {});
		const text = lines.join('\n');
		for (const name of Object.keys(openuiLibrary.functions)) {
			if (!CORE_FUNCTIONS.has(name)) expect(text, name).toContain(`@${name}(`);
		}
		expect(text).not.toContain('@Range(');
		for (const group of OPENUI_FUNCTION_GROUPS) {
			expect(
				lines.filter((l) => l.startsWith(`${group.name}: @`)),
				group.name
			).toHaveLength(1);
		}
		expect(text).toContain(
			'@Percent(part: number, total: number) (part/total*100; 0 if total is 0)'
		);
		expect(text).not.toMatch(/\) → (number|string|boolean|any|\{|\[|\()/);
	});

	it('lists tool widgets only next to their tools', () => {
		expect(components(openuiPrompt())).not.toContain('Weather');
		expect(openuiPrompt()).not.toContain('@Tool(');
		const withWeather = openuiPrompt(['get_weather']);
		expect(components(withWeather)).toContain('Weather');
		expect(withWeather).toContain('- @Tool(name, n?: number)');
	});

	it('caches per tool set', () => {
		const weather = openuiPrompt(['get_weather']);
		expect(openuiPrompt(['get_weather'])).toBe(weather);
		expect(openuiPrompt()).not.toBe(weather);
	});

	it("parses the prompt's own example program", () => {
		const fence = /```openui\n([\s\S]*?)\n```/.exec(openuiPrompt());
		expect(fence?.[1]).toBe(OPENUI_EXAMPLE);
		const result = createParser(openuiLibrary.toJSONSchema(), OPENUI_ROOT).parse(OPENUI_EXAMPLE);
		expect(result.root?.typeName).toBe('Col');
		expect(result.meta.errors).toEqual([]);
		expect(result.stateDeclarations).toEqual({ $months: 12 });
		// The constructs local models get wrong most: a list via @Each, a Button's action.
		expect(OPENUI_EXAMPLE).toMatch(/Row\(@Each\(/);
		expect(OPENUI_EXAMPLE).toMatch(/Button\(\w+, @ToAssistant\(/);
	});
});
