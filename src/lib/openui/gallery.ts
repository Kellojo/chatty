/**
 * The Interactive UI gallery's content (`/settings/interactive-ui`): every
 * component of `openuiLibrary` by group with its reach, signature and example
 * programs, every function with a live sample, and the compositions. Built
 * once from the library and the example files in `examples/`. Server-free.
 */
import {
	createParser,
	createStore,
	evaluateRoot,
	type EvaluationContext,
	type Library,
	type OpenUIError
} from '@openuidev/lang-core';
import {
	CORE_FUNCTIONS,
	OPENUI_FUNCTION_GROUPS,
	OPENUI_ROOT,
	OPENUI_TOOL_GATED,
	openuiComponentReach,
	openuiLibrary,
	type OpenUIReach
} from './library.js';
import { signatureOf } from './signature.js';
import { resolveToolReference, type ToolResultScope } from './tool-results.js';
import { compositionExamples } from './examples/compositions.js';
import { coreExamples } from './examples/core.js';
import { drawingMediaExamples } from './examples/drawing-media.js';
import { FUNCTION_EXAMPLES, LANG_CORE_BUILTINS } from './examples/functions.js';
import { inputsPlayExamples } from './examples/inputs-play.js';
import { layoutTextExamples } from './examples/layout-text.js';
import { REFERENCE_FUNCTION_NOTES } from './examples/reference.js';
import { COMPONENT_SUMMARIES } from './examples/summaries.js';
import { widgetExamples, widgetToolResults } from './examples/widgets.js';

/** The shape of every examples file's entries. */
export interface ExampleProgram {
	name: string;
	group: string;
	program: string;
	note?: string;
}

/** An example on the page, with its anchor id (`c-Button-1`, `comp-trip-planner`). */
export interface GalleryExample extends ExampleProgram {
	id: string;
}

export interface GalleryComponent {
	name: string;
	reach: OpenUIReach | undefined;
	/** Only listed in the prompt next to its tools. */
	gated: boolean;
	signature: string;
	/** What it is, for people. */
	summary: string;
	/** The library's description: notes for the model. */
	description: string;
	examples: GalleryExample[];
	/** Other examples it appears in, when it has none of its own. */
	usedIn: GalleryExample[];
}

export interface GalleryGroup {
	id: string;
	name: string;
	components: GalleryComponent[];
	/** Examples of the group that don't belong to one component. */
	more: GalleryExample[];
	/** Things to ask the assistant for that this group's components answer. */
	asks: string[];
}

/** Prompts that show off each group, for the gallery's "Try asking" chips. */
const GROUP_ASKS: Record<string, string[]> = {
	Layout: ['Compare these three phones side by side', 'Put the trip options in cards'],
	Content: [
		'Chart my monthly spending',
		'Give me a packing checklist for a weekend away',
		'Show the key numbers of this report'
	],
	Inputs: [
		'Make a mortgage calculator with sliders',
		'Let me pick a date and count the days until it'
	],
	Widgets: [
		'What’s the weather in Lisbon this week?',
		'Find cafés near the station on a map',
		'Draft an email to my landlord about the broken heating',
		'Compare flights from Berlin to Lisbon before Christmas'
	],
	Play: ['Quiz me on Spanish verbs with flashcards', 'Start a 25-minute focus timer'],
	Drawing: ['Draw a diagram of the water cycle', 'Sketch a simple floor plan of a studio'],
	Media: ['Show a live demo of CSS flexbox', 'Find a video on shaping sourdough']
};

/** Core: the system prompt teaches it; extra: the extras skill; unlisted: works, never taught. */
export type GalleryReach = OpenUIReach | 'unlisted';

export interface GalleryFunction {
	name: string;
	signature: string;
	description: string;
	reach: GalleryReach;
	/** A lang-core builtin rather than one of the library's functions. */
	builtin: boolean;
	/** How it differs from the reference library's. */
	note?: string;
	/** The sample expression evaluated on the page. */
	example?: string;
}

export interface GalleryFunctionGroup {
	name: string;
	functions: GalleryFunction[];
}

/** The fake tool calls `@Tool(…)` examples read, as one reply's parts. */
export const GALLERY_TOOL_SCOPE: ToolResultScope = { parts: widgetToolResults };

export const slugify = (text: string): string =>
	text
		.normalize('NFKD')
		.replace(/[̀-ͯ]/g, '')
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '');

/**
 * A signature cut where it may wrap: after each top-level argument, and after
 * each `|` of an argument too long for a narrow line. Every other space is a
 * no-break space, so `width?: number` never splits across lines.
 */
export function signatureSegments(signature: string, long = 36): string[] {
	const args: string[] = [];
	let depth = 0;
	let quoted = false;
	let current = '';
	for (let i = 0; i < signature.length; i++) {
		const c = signature[i];
		if (c === '"') quoted = !quoted;
		else if (!quoted && '([{<'.includes(c)) depth++;
		else if (!quoted && ')]}>'.includes(c)) depth--;
		const between = c === ' ' && depth === 1 && !quoted && signature[i - 1] === ',';
		current += c === ' ' && !between ? '\u00a0' : c;
		if (between) {
			args.push(current);
			current = '';
		}
	}
	args.push(current);
	// A union's alternatives hold no spaces or commas of their own once tightened.
	return args.flatMap((arg) => (arg.length > long ? arg.split(/(?<=\|)/) : [arg]));
}

const spec = openuiLibrary.toSpec();

/** Component names a program calls, in order (functions are `@`-prefixed, so not matched). */
const calledComponents = (program: string): string[] =>
	[...program.matchAll(/(?<![@\w.$])([A-Z]\w*)\(/g)]
		.map((m) => m[1])
		.filter((n) => Object.hasOwn(spec.components, n));

const LAYOUT = new Set(['Col', 'Row', 'Grid', 'Card']);

/** Every component example, in file order: core first, the reference groups, then the widgets. */
export const COMPONENT_EXAMPLES: ExampleProgram[] = [
	...coreExamples,
	...layoutTextExamples,
	...inputsPlayExamples,
	...drawingMediaExamples,
	...widgetExamples
];

export const COMPOSITION_EXAMPLES: GalleryExample[] = (() => {
	const seen = new Set<string>();
	return compositionExamples.map((e) => {
		let id = `comp-${slugify(e.name)}`;
		for (let n = 2; seen.has(id); n++) id = `comp-${slugify(e.name)}-${n}`;
		seen.add(id);
		return { ...e, id };
	});
})();

/** The component groups in the library's order, each component with its examples. */
export const GALLERY_GROUPS: GalleryGroup[] = (() => {
	const groups = (spec.componentGroups ?? []).map((g) => ({ name: g.name, names: g.components }));
	const grouped = new Set(groups.flatMap((g) => g.names));
	const ungrouped = Object.keys(spec.components).filter((n) => !grouped.has(n));
	if (ungrouped.length) groups.push({ name: 'Other', names: ungrouped });
	const groupOf = new Map(groups.flatMap((g) => g.names.map((n) => [n, g.name] as const)));

	// Each example belongs to the component it is named after ("Clock (now)": Clock), else to
	// the first one of its own group it uses, else to the first one that isn't a layout.
	const own = new Map<string, GalleryExample[]>();
	const more = new Map<string, GalleryExample[]>();
	const usedBy = new Map<string, GalleryExample[]>();
	const ids = new Set<string>();
	const uniqueId = (base: string) => {
		let id = base;
		for (let n = 2; ids.has(id); n++) id = `${base}-${n}`;
		ids.add(id);
		return id;
	};
	for (const example of COMPONENT_EXAMPLES) {
		const named = example.name.split(/[\s(]/, 1)[0];
		const called = calledComponents(example.program);
		const owner = Object.hasOwn(spec.components, named)
			? named
			: (called.find((n) => groupOf.get(n) === example.group) ??
				called.find((n) => !LAYOUT.has(n)));
		if (owner) {
			const list = own.get(owner) ?? [];
			const entry = { ...example, id: uniqueId(`c-${owner}-${list.length + 1}`) };
			own.set(owner, [...list, entry]);
			for (const n of new Set(called)) usedBy.set(n, [...(usedBy.get(n) ?? []), entry]);
		} else {
			const group = groups.some((g) => g.name === example.group) ? example.group : 'Other';
			const entry = { ...example, id: uniqueId(`c-${slugify(example.name)}`) };
			more.set(group, [...(more.get(group) ?? []), entry]);
			for (const n of new Set(called)) usedBy.set(n, [...(usedBy.get(n) ?? []), entry]);
		}
	}

	return groups.map((g) => ({
		id: `g-${slugify(g.name)}`,
		name: g.name,
		components: g.names.map((name): GalleryComponent => {
			const s = spec.components[name];
			const examples = own.get(name) ?? [];
			return {
				name,
				reach: openuiComponentReach(name),
				gated: OPENUI_TOOL_GATED.has(name),
				signature: signatureOf({ ...s, description: '' }),
				summary: COMPONENT_SUMMARIES[name] ?? '',
				description: s.description ?? '',
				examples,
				usedIn: examples.length ? [] : (usedBy.get(name) ?? []).slice(0, 4)
			};
		}),
		more: more.get(g.name) ?? [],
		asks: GROUP_ASKS[g.name] ?? []
	}));
})();

/** The functions by theme: lang-core's builtins, then the library's groups, then @Tool. */
export const GALLERY_FUNCTION_GROUPS: GalleryFunctionGroup[] = (() => {
	const fns = spec.functions ?? {};
	const ours = (name: string): GalleryFunction => ({
		name,
		signature: signatureOf(fns[name], '@'),
		description: fns[name].description ?? '',
		reach: CORE_FUNCTIONS.has(name) ? 'core' : 'extra',
		builtin: false,
		note: REFERENCE_FUNCTION_NOTES[name],
		example: FUNCTION_EXAMPLES[name]
	});
	return [
		{
			name: 'Built in',
			functions: LANG_CORE_BUILTINS.map((b) => ({
				name: b.name,
				signature: `@${b.signature}`,
				description: b.description,
				reach: b.taught ? 'core' : 'unlisted',
				builtin: true,
				example: FUNCTION_EXAMPLES[b.name]
			}))
		},
		...OPENUI_FUNCTION_GROUPS.map((g) => ({
			name: g.name,
			functions: g.functions.filter((n) => fns[n] && n !== 'Tool').map(ours)
		})),
		...(fns.Tool
			? [
					{
						name: 'Tool results',
						functions: [{ ...ours('Tool'), example: '@Tool("get_weather").location.name' }]
					}
				]
			: [])
	];
})();

// ── Evaluating a sample ─────────────────────────────────────────────────────

const schema = openuiLibrary.toJSONSchema();

/** The library's functions as the renderer runs them, @Tool reading the gallery's tool calls. */
export const GALLERY_FUNCTIONS: NonNullable<EvaluationContext['functions']> = {
	...Object.fromEntries(
		Object.entries(schema.functions ?? {}).map(([name, s]) => [
			name,
			{ ...s, fn: openuiLibrary.functions[name].fn }
		])
	),
	...(schema.functions?.Tool
		? {
				Tool: {
					...schema.functions.Tool,
					fn: (args: unknown) =>
						resolveToolReference(
							{ scope: GALLERY_TOOL_SCOPE, streaming: false },
							args as { name: string; n?: number | null }
						)
				}
			}
		: {})
};

/** Evaluates one expression (`@Pow(2, 10)`) the way a program would. */
export function evaluateExpression(expression: string): { value: unknown; error: string | null } {
	try {
		const result = createParser(schema, OPENUI_ROOT).parse(
			`root = ${OPENUI_ROOT}([value])\nvalue = ${expression}`
		);
		const parseError = result.meta.errors.find((e) => e.severity !== 'warning');
		if (parseError) return { value: null, error: parseError.message };
		const errors: OpenUIError[] = [];
		const root = evaluateRoot(result, {
			ctx: {
				getState: () => null,
				resolveRef: () => null,
				functions: GALLERY_FUNCTIONS,
				reportError: (message) => errors.push({ source: 'runtime', code: 'runtime-error', message })
			},
			library: openuiLibrary as unknown as Library,
			store: createStore(),
			errors
		});
		if (errors.length) return { value: null, error: errors[0].message };
		const children = root?.props.children;
		return { value: Array.isArray(children) ? children[0] : null, error: null };
	} catch (e) {
		return { value: null, error: e instanceof Error ? e.message : String(e) };
	}
}

/** A value as compact JSON, long fractions cut to four decimals. */
export function formatValue(value: unknown): string {
	if (value === undefined) return 'undefined';
	return JSON.stringify(value, (_, v: unknown) =>
		typeof v === 'number' && !Number.isInteger(v) ? Number(v.toFixed(4)) : v
	);
}
