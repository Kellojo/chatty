/**
 * The system prompt section teaching the model OpenUI Lang: generative UI
 * written in ```openui fences inside normal markdown answers, rendered by
 * `components/openui/` against the shared library in `$lib/openui/library`.
 *
 * Built here from the library's spec (lang-core's signatures) rather than with
 * lang-core's `generateSystemPrompt`: that one is written for a whole-answer,
 * patch-edited dashboard, with streaming and edit advice, at over twice the
 * size. Local models pay for every token, so this keeps the syntax the model
 * needs ($variables, @Each, actions) and one example, and little else.
 *
 * Widgets that only apply next to a tool are listed only when that tool is in
 * the conversation (see `openuiLibraryFor`), so the prompt stays small and
 * stays stable for the whole conversation. Tool-fed ones (Weather, Clock,
 * Calc, …) take `@Tool("name")`, which the client resolves from the reply's
 * tool calls; their tool's description shows the call too.
 *
 * The user's tier (`OpenUITier`) picks how much is taught: `essential` (the
 * default) the core components and a few functions, `full` every component
 * and function, the extra functions one compact line per theme.
 */
import {
	DEFAULT_OPENUI_TIER,
	ESSENTIAL_FUNCTIONS,
	OPENUI_FUNCTION_GROUPS,
	OPENUI_ROOT,
	openuiLibraryFor,
	type OpenUILibrary,
	type OpenUITier
} from '$lib/openui/library.js';
import type { ComponentPromptSpec } from '@openuidev/lang-core';
import { signatureBrief, signatureLine } from '$lib/openui/signature.js';

const INTRO = `## Generative UI (OpenUI)
Answer in markdown, and add an \`\`\`openui fence where UI adds what prose can't: places (Map), events, pictures, key figures (Stat), shares and trends (Chart), steps to tick off (Checklist), things to try (inputs), next steps to click (Button), and tool data. Never restate the prose in UI: each fact goes in the text or the UI, not both; a plain list or table stays markdown. Explanations stay prose; small talk needs no UI. When a fence carries the answer, frame it in a sentence or two; no recap. Each fence is a complete program, never a patch; no openui-lang outside fences.`;

const SYNTAX = [
	`One \`name = expression\` per line, \`root = ${OPENUI_ROOT}([...])\` first; names may be used before their definition; unreachable ones don't render; \`$\` names hold values, never components. Arguments go in signature order (trailing optional ones may be dropped), never \`name: value\`; lists always in [ ], even of one: \`Row([a, b])\`, \`Card([list])\`.`,
	'Operators: + - * / % (+ joins text), == != > < >= <=, && || !, c ? a : b, x[i], x.field (on an array: each item’s field).',
	'State: `$name = literal default`, only for what an input or @Set changes; `$binding` props (inputs) read and write a whole `$name`, never `$list[i]`; computed values get plain names (`total = $n * 2`) and update live.',
	'@Each(array, "item", Comp(item.field)) renders per item (write it inline); @Count/@Sum/@Avg/@Min/@Max(array); @Round(n, decimals); @Sort(array, field, "asc"|"desc"); @Filter(array, field, "=="|"!="|">"|"<"|"contains", value).',
	'Button actions (click only): @ToAssistant("text") replies as the user; @OpenUrl(url); @Set($var, value); @Reset($var); several: Action([...]); none: sends the label.',
	'Keep it small: `Card([children], "title")`, shallow nesting, each name defined once.',
	'Take data from tool results; never invent figures, coordinates, dates or URLs (no Map without coordinates from a tool).'
];

/** Listed with Links (web tools): one sources card per answer, never URLs as text. */
const CITATIONS =
	'Citing web results ([1], [2]… inline) needs `Links([every cited URL, in [n] order])` last in your fence’s root list, e.g. `root = Col([card, Links(["https://…"])])`; never URLs or Links as text.';

/** The prompt's example; the tests parse it with the real library. */
export const OPENUI_EXAMPLE = `root = ${OPENUI_ROOT}([card])
$months = 12
card = Card([slider, total, ask], "Savings")
slider = Slider($months, 1, 60, 1, "Months")
total = Stat("Saved", "€" + $months * 250)
ask = Row(@Each(["ETF", "Bank"], "x", Button(x, @ToAssistant("Compare " + x))), "sm", "center")`;

const cache = new Map<string, string>();

export interface OpenUIPromptOptions {
	/** How much of the library to teach; the renderer handles all of it either way. */
	tier?: OpenUITier;
}

/**
 * The OpenUI prompt section for a conversation with these tools (deferred
 * ones too), at the user's tier. Cached per tier and tool set.
 */
export function openuiPrompt(
	toolNames: Iterable<string> = [],
	{ tier = DEFAULT_OPENUI_TIER }: OpenUIPromptOptions = {}
): string {
	const library = openuiLibraryFor(toolNames, { tier });
	const key = `${tier}:${library.__libraryId}`;
	let prompt = cache.get(key);
	if (prompt === undefined) {
		const spec = library.toSpec();
		// Group order (layout, content, inputs, widgets), then anything ungrouped.
		const names = new Set([
			...(spec.componentGroups ?? []).flatMap((g) => g.components),
			...Object.keys(spec.components)
		]);
		const components = [...names].flatMap((n) => (spec.components[n] ? [spec.components[n]] : []));
		const fns = spec.functions ?? {};
		// The essential functions one per line with their descriptions, in their listed order…
		const essential = [...ESSENTIAL_FUNCTIONS].flatMap((n) => (fns[n] ? [fns[n]] : []));
		// …the rest (full tier) compactly, one line per theme.
		const grouped = openuiFunctionGroupLines(fns);
		const types = openuiTypeLines(library);
		prompt = [
			INTRO,
			'',
			...SYNTAX.map((rule) => `- ${rule}`),
			...(spec.components.Links ? [`- ${CITATIONS}`] : []),
			...essential.map((f) => `- ${signatureLine(f, '@')}`),
			...(grouped.length ? ['', 'More functions:', ...grouped] : []),
			'',
			'Components (? = optional, untyped = string):',
			...components.map((c) => signatureLine(c)),
			...types,
			'',
			'Example:',
			'```openui',
			OPENUI_EXAMPLE,
			'```'
		].join('\n');
		cache.set(key, prompt);
	}
	return prompt;
}

/**
 * The non-essential functions of `fns`, one line per theme (`Text: @Plural(…); …`):
 * the full tier's "More functions", and the extras skill (`openui-skill.ts`).
 */
export function openuiFunctionGroupLines(fns: Record<string, ComponentPromptSpec>): string[] {
	return OPENUI_FUNCTION_GROUPS.flatMap((g) => {
		const members = g.functions.flatMap((n) =>
			fns[n] && !ESSENTIAL_FUNCTIONS.has(n) ? [signatureBrief(fns[n])] : []
		);
		return members.length ? [`${g.name}: ${members.map((m) => `@${m}`).join('; ')}`] : [];
	});
}

/** Shared prop types tagged in the library (`Tone`, `Gap`), spelled out once each. */
export function openuiTypeLines(library: OpenUILibrary): string[] {
	const components = library.toSpec().components;
	return Object.entries(library.toJSONSchema().$defs ?? {}).flatMap(([name, def]) => {
		const values = (def as { enum?: unknown }).enum;
		return Array.isArray(values) && !components[name]
			? [`${name}: ${values.map((v) => JSON.stringify(v)).join('|')}`]
			: [];
	});
}
