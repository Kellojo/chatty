/**
 * The OpenUI component library the model writes ```openui fences with.
 *
 * Shared and server-free: the server generates the prompt section from it
 * (`server/llm/openui.ts`), the client parses and renders fences against it
 * (`components/openui/`). Components here are schemas only; the client maps
 * each name to its Svelte component in `components/openui/registry.ts`.
 *
 * Signatures are positional in OpenUI Lang, so the key order of each `props`
 * object is the argument order the model writes.
 *
 * Core and extras: the renderer always parses and renders with everything
 * (`openuiLibrary`), but the system prompt only teaches the core components
 * and `CORE_FUNCTIONS` (see `openuiLibraryFor`). The extra component sets and
 * the other functions are taught by the bundled `interactive-ui-extras` skill
 * (`server/llm/openui-skill.ts`), which the model loads when it needs them.
 *
 * Adding a component group: define its components with `def` (`./schema.js`)
 * in a file that exports `fooComponents: DefinedComponent[]` and `fooGroups:
 * { name, components: string[] }[]` (a group named like an existing one, e.g.
 * "Layout", is merged into it), map each name to its Svelte component in
 * `registry.ts`, and add one entry to `COMPONENT_SETS` below:
 *
 *     import { fooComponents, fooGroups } from './defs/foo.js';
 *     { components: fooComponents, groups: fooGroups, reach: 'extra' },
 *
 * `reach: 'extra'` keeps it out of the system prompt and in the extras skill;
 * `core` lists it in the prompt.
 */
import {
	createLibrary,
	defineFunction,
	type ComponentGroup,
	type DefinedComponent,
	type DefinedFunction
} from '@openuidev/lang-core';
import { z } from 'zod';
import { colorFunctions } from './functions/color.js';
import { dataFunctions } from './functions/data.js';
import { dateFunctions } from './functions/date.js';
import { financeFunctions } from './functions/finance.js';
import { listFunctions } from './functions/list.js';
import { mathFunctions } from './functions/math.js';
import { textFunctions } from './functions/text.js';
import { liveEntropy, volatileFunctions } from './functions/volatile.js';
import { drawingMediaComponents, drawingMediaGroups, Image } from './defs/drawing-media.js';
import { inputsPlayComponents, inputsPlayGroups } from './defs/inputs-play.js';
import { layoutTextComponents, layoutTextGroups } from './defs/layout-text.js';
import { travelComponents, travelGroups } from './defs/travel.js';
import { action, bindable, children, def, gap, option, tone } from './schema.js';

/** The bundled skill that teaches the extras (`server/llm/openui-skill.ts`). */
export const OPENUI_SKILL_NAME = 'interactive-ui-extras';

/** Where the model learns a component or function: the system prompt (`core`) or the extras skill (`extra`). */
export type OpenUIReach = 'core' | 'extra';

/** The fence languages rendered as OpenUI. `openui-lang` is what lang-core's own docs use. */
export const OPENUI_FENCES = ['openui', 'openui-lang'] as const;

/** Statement name every program starts from, and the component it should be. */
export const OPENUI_ROOT = 'Col';

// ── Layout ──────────────────────────────────────────────────────────────────

const Col = def('Col', '', z.object({ children, gap: gap.optional() }));
const Row = def(
	'Row',
	'',
	z.object({
		children,
		gap: gap.optional(),
		align: z.enum(['start', 'center', 'end', 'between']).optional()
	})
);
const Grid = def('Grid', '', z.object({ children, columns: z.number().optional() }));
const Card = def(
	'Card',
	'',
	z.object({ children, title: z.string().optional(), subtitle: z.string().optional() })
);
const Divider = def('Divider', '', z.object({}));

// ── Content ─────────────────────────────────────────────────────────────────

const Title = def(
	'Title',
	'level 1-3',
	z.object({ text: z.string(), level: z.number().optional() })
);
const Text = def('Text', '', z.object({ text: z.string(), tone: tone.optional() }));
const Caption = def('Caption', 'small, muted', z.object({ text: z.string() }));
const Badge = def('Badge', '', z.object({ text: z.string(), tone: tone.optional() }));
const Stat = def(
	'Stat',
	'key figure',
	z.object({
		label: z.string(),
		value: z.union([z.string(), z.number()]),
		delta: z.string().optional(),
		tone: tone.optional()
	})
);
const ListItem = def(
	'ListItem',
	'',
	z.object({
		title: z.string(),
		description: z.string().optional(),
		trailing: z.string().optional()
	})
);
// A plain string item is shown as a ListItem with that title: small models write them anyway.
const List = def(
	'List',
	'',
	z.object({
		items: z.array(z.union([ListItem.ref, z.string()])),
		ordered: z.boolean().optional()
	})
);
// Ticks are its own state, so a list of things to do needs no `$var` per item.
const Checklist = def(
	'Checklist',
	'steps, packing, ingredients; ticks itself',
	z.object({ items: z.array(z.string()), title: z.string().optional() })
);
const Table = def(
	'Table',
	'',
	z.object({
		columns: z.array(z.string()),
		rows: z.array(z.array(z.union([z.string(), z.number()])))
	})
);
const Link = def('Link', '', z.object({ text: z.string(), url: z.string() }));
const Chart = def(
	'Chart',
	'pie: one dataset',
	z.object({
		type: z.enum(['bar', 'line', 'area', 'pie']),
		labels: z.array(z.string()),
		datasets: z.array(z.object({ label: z.string().optional(), data: z.array(z.number()) })),
		title: z.string().optional()
	})
);

// ── Inputs ──────────────────────────────────────────────────────────────────

const Button = def(
	'Button',
	'',
	z.object({
		label: z.string(),
		action: action().optional(),
		variant: z.enum(['default', 'secondary', 'outline', 'ghost']).optional()
	})
);
const Slider = def(
	'Slider',
	'',
	z.object({
		value: bindable(z.number()),
		min: z.number(),
		max: z.number(),
		step: z.number().optional(),
		label: z.string().optional()
	})
);
const Select = def(
	'Select',
	'',
	z.object({
		value: bindable(z.string()),
		options: z.array(option),
		label: z.string().optional()
	})
);
const Input = def(
	'Input',
	'',
	z.object({
		value: bindable(z.string()),
		placeholder: z.string().optional(),
		label: z.string().optional(),
		type: z.enum(['email', 'number', 'url']).optional()
	})
);
const Checkbox = def('Checkbox', '', z.object({ value: bindable(z.boolean()), label: z.string() }));

// ── Widgets: the app's rich cards ───────────────────────────────────────────
// Tool-fed ones take the tool's result as one value: `@Tool("name")`, which the
// renderer resolves from the reply's tool calls (see `tool-results.ts`), or the
// result's JSON written out (older programs, or a model that copies it anyway).

const data = z.record(z.string(), z.unknown());
const records = z.array(data);

const Weather = def('Weather', '@Tool("get_weather") as is', z.object({ data }));
const Clock = def('Clock', '@Tool("now"), or {zones: [{label, tz}]}', z.object({ data }));
const Calc = def('Calc', '@Tool("calculate") etc.', z.object({ data }));
const Memory = def(
	'Memory',
	'no items: this reply’s writes',
	z.object({ items: records.optional() })
);
const Agent = def('Agent', '@Tool("create_agent") etc.', z.object({ data }));
const Chats = def(
	'Chats',
	'@Tool("search_chats")',
	z.object({ chats: records, title: z.string().optional() })
);
const Links = def(
	'Links',
	'cited pages in [n] order, at the end',
	z.object({ urls: z.array(z.string()), title: z.string().optional() })
);

const marker = z.object({
	name: z.string(),
	lat: z.number(),
	lng: z.number(),
	address: z.string().optional(),
	phone: z.string().optional(),
	website: z.string().optional(),
	rating: z.number().optional(),
	notes: z.string().optional()
});
const MapView = def(
	'Map',
	'places, best first, ≤10; route: join in order',
	z.object({
		markers: z.array(marker),
		title: z.string().optional(),
		route: z.boolean().optional()
	})
);

const event = z.object({
	title: z.string(),
	start: z.string(),
	end: z.string().optional(),
	venue: z.string().optional(),
	city: z.string().optional(),
	price: z.string().optional(),
	status: z.enum(['soldout', 'few', 'cancelled', 'postponed', 'free']).optional(),
	url: z.string().optional(),
	image: z.string().optional(),
	notes: z.string().optional(),
	calendar: z.string().optional(),
	color: z.string().optional()
});
const Events = def(
	'Events',
	'or calendar; 1 per date+venue; start "2026-11-14T20:00" or date; image: poster URL',
	z.object({ events: z.array(event), title: z.string().optional() })
);

// Kept short for the prompt; the widget also reads bcc, starred, attachments and mail tools' field names.
const mail = z.object({
	subject: z.string(),
	body: z.string().optional(),
	to: z.array(z.string()).optional(),
	cc: z.array(z.string()).optional(),
	from: z.string().optional(),
	date: z.string().optional(),
	draft: z.boolean().optional(),
	unread: z.boolean().optional()
});
const Email = def(
	'Email',
	'draft: true if you wrote it; [Name] marks a gap; "Name <a@b.c>"',
	z.object({ emails: z.array(mail), title: z.string().optional() })
);

const todo = z.object({
	title: z.string(),
	done: z.boolean().optional(),
	due: z.string().optional(),
	priority: z.enum(['high', 'medium', 'low']).optional(),
	flagged: z.boolean().optional(),
	notes: z.string().optional(),
	list: z.string().optional(),
	color: z.string().optional()
});
const Todos = def(
	'Todos',
	'due: local time or date; skip done unless asked',
	z.object({ items: z.array(todo), title: z.string().optional() })
);

const meal = z.object({
	date: z.string(),
	slot: z.string(),
	name: z.string().optional(),
	servings: z.number().optional(),
	calories: z.number().optional(),
	minutes: z.number().optional()
});
const Mealplan = def(
	'Mealplan',
	'items verbatim; slot: Breakfast/Lunch/Dinner/Snack; from/to: asked range YYYY-MM-DD',
	z.object({
		items: z.array(meal),
		from: z.string().optional(),
		to: z.string().optional(),
		title: z.string().optional()
	})
);
const File = def(
	'File',
	'workspace file (relative path): document preview, download',
	z.object({ name: z.string(), path: z.string() })
);

// ── Functions ───────────────────────────────────────────────────────────────
// The pure ones live in `functions/`, by theme; @Tool is this app's own.

// The renderer swaps in a resolver per reply (see `tool-results.ts`); this bare one finds nothing.
const Tool = defineFunction({
	name: 'Tool',
	description: 'that tool’s latest result in this reply (n: its nth call), so call it first',
	params: z.object({ name: z.string(), n: z.number().optional() }),
	fn: (): unknown => null
});

/** The functions by theme, in listing order: the extras skill lists one line per group. */
const FUNCTION_SETS: { name: string; functions: DefinedFunction[] }[] = [
	{ name: 'Math', functions: [...mathFunctions, ...financeFunctions, ...colorFunctions] },
	{ name: 'Text', functions: textFunctions },
	{ name: 'Lists', functions: listFunctions },
	{ name: 'Dates', functions: dateFunctions },
	{ name: 'Data', functions: dataFunctions },
	// Drawn from live entropy here; the renderer freezes them per program (see `functions/volatile.ts`).
	{ name: 'Random & time', functions: volatileFunctions(liveEntropy) }
];

/** The functions the system prompt lists, each with its description; the skill teaches the rest. */
export const CORE_FUNCTIONS: ReadonlySet<string> = new Set([
	'Range',
	'Pow',
	'Format',
	'Join',
	'Tool'
]);

/** Function groups by name, for the extras skill's one-line-per-group listing. */
export const OPENUI_FUNCTION_GROUPS: readonly { name: string; functions: string[] }[] =
	FUNCTION_SETS.map((s) => ({ name: s.name, functions: s.functions.map((f) => f.name) }));

const FUNCTIONS: DefinedFunction[] = FUNCTION_SETS.flatMap((s) => s.functions);

// ── Library ─────────────────────────────────────────────────────────────────

const some = (names: ReadonlySet<string>, ...tools: string[]) => tools.some((t) => names.has(t));

/** Widgets that only apply when the conversation has matching tools; see `openuiLibraryFor`. */
const GATED: Record<string, (toolNames: ReadonlySet<string>) => boolean> = {
	Weather: (names) => names.has('get_weather'),
	Clock: (names) => some(names, 'now', 'convert'),
	Calc: (names) => some(names, 'calculate', 'statistics', 'convert_units'),
	Memory: (names) =>
		some(names, 'create_concept', 'update_concept', 'delete_concept', 'remember_preference'),
	Agent: (names) => some(names, 'create_agent', 'get_agent', 'update_agent'),
	Chats: (names) => names.has('search_chats'),
	Links: (names) => some(names, 'web_search', 'fetch'),
	Mealplan: (names) => [...names].some((n) => /meal|recipe/i.test(n)),
	Todos: (names) => [...names].some((n) => /remind|to_?do|task/i.test(n) && !/coding/i.test(n)),
	// The browser saves downloads into the workspace; paperless_file returns a path that works too.
	File: (names) => some(names, 'fs_write', 'code_exec', 'browser_open', 'paperless_file')
};

/**
 * Components the library offers, the groups they are listed under, and where
 * the model learns them (`core`: the system prompt; `extra`: the extras
 * skill). Groups with the same name across sets are merged.
 */
export interface ComponentSet {
	components: DefinedComponent[];
	groups: ComponentGroup[];
	reach: OpenUIReach;
}

const CORE: ComponentSet = {
	reach: 'core',
	components: [
		Col,
		Row,
		Grid,
		Card,
		Divider,
		Title,
		Text,
		Caption,
		Badge,
		Stat,
		List,
		ListItem,
		Checklist,
		Table,
		Link,
		Image,
		Chart,
		Button,
		Slider,
		Select,
		Input,
		Checkbox,
		Weather,
		Clock,
		Calc,
		Memory,
		Agent,
		Chats,
		Links,
		MapView,
		Events,
		Email,
		Todos,
		Mealplan,
		File
	],
	groups: [
		{ name: 'Layout', components: ['Col', 'Row', 'Grid', 'Card', 'Divider'] },
		{
			name: 'Content',
			components: [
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
				'Image',
				'Chart'
			]
		},
		{ name: 'Inputs', components: ['Button', 'Slider', 'Select', 'Input', 'Checkbox'] },
		{
			name: 'Widgets',
			components: [
				'Map',
				'Events',
				'Email',
				'Weather',
				'Clock',
				'Calc',
				'Memory',
				'Agent',
				'Chats',
				'Links',
				'Todos',
				'Mealplan',
				'File'
			]
		}
	]
};

/** Every component set; register more here (see the top of this file). */
const COMPONENT_SETS: ComponentSet[] = [
	CORE,
	{ components: layoutTextComponents, groups: layoutTextGroups, reach: 'extra' },
	{ components: inputsPlayComponents, groups: inputsPlayGroups, reach: 'extra' },
	{ components: drawingMediaComponents, groups: drawingMediaGroups, reach: 'extra' },
	{ components: travelComponents, groups: travelGroups, reach: 'extra' }
];

const ALL_COMPONENTS = COMPONENT_SETS.flatMap((s) => s.components);

/** The sets' groups merged by name, in first-seen order. */
const ALL_GROUPS: ComponentGroup[] = (() => {
	const merged = new Map<string, ComponentGroup>();
	for (const group of COMPONENT_SETS.flatMap((s) => s.groups)) {
		const seen = merged.get(group.name);
		if (!seen) merged.set(group.name, { ...group, components: [...group.components] });
		else {
			seen.components.push(...group.components);
			if (group.notes) seen.notes = [...(seen.notes ?? []), ...group.notes];
		}
	}
	return [...merged.values()];
})();

/** Each component's reach: `core` if any set lists it there. */
const COMPONENT_REACH = new Map<string, OpenUIReach>();
for (const set of COMPONENT_SETS) {
	for (const c of set.components) {
		if (COMPONENT_REACH.get(c.name) !== 'core') COMPONENT_REACH.set(c.name, set.reach);
	}
}

/**
 * Where the model learns this component (`core`: the system prompt; `extra`:
 * the extras skill); undefined for a name the library doesn't have.
 */
export const openuiComponentReach = (name: string): OpenUIReach | undefined =>
	COMPONENT_REACH.get(name);

/** Widgets only listed next to their tools (see `openuiLibraryFor`). For the gallery. */
export const OPENUI_TOOL_GATED: ReadonlySet<string> = new Set(Object.keys(GATED));

/** The widgets `@Tool` feeds: the function is only listed next to one of them. */
const TOOL_FED = new Set(['Weather', 'Clock', 'Calc', 'Agent', 'Chats']);
/** Ungated widgets `@Tool` can feed too, with the tools that feed them. */
const ALSO_TOOL_FED: Record<string, string[]> = { Map: ['search_places'] };

/** Whether a library of these components, next to these tools, lists `@Tool`. */
function listsTool(components: DefinedComponent[], toolNames: ReadonlySet<string> | null): boolean {
	return components.some(
		(c) =>
			TOOL_FED.has(c.name) ||
			(ALSO_TOOL_FED[c.name] ?? []).some((t) => toolNames === null || toolNames.has(t))
	);
}

function build(components: DefinedComponent[], functions: DefinedFunction[], toolFed: boolean) {
	const names = new Set(components.map((c) => c.name));
	return createLibrary({
		components,
		componentGroups: ALL_GROUPS.map((g) => ({
			...g,
			components: g.components.filter((n) => names.has(n))
		})).filter((g) => g.components.length > 0),
		functions: toolFed ? [...functions, Tool] : functions,
		root: OPENUI_ROOT
	});
}

/** Every component and function: what the client parses and renders with. */
export const openuiLibrary = build(ALL_COMPONENTS, FUNCTIONS, listsTool(ALL_COMPONENTS, null));

export type OpenUILibrary = typeof openuiLibrary;

const byKey = new Map<string, OpenUILibrary>();

/**
 * The library a conversation with these tools is told about in the system
 * prompt: the core components and functions, with the gated widgets only next
 * to their tools (they show those tools' results). Saved fences with any
 * component or function still render, as the client always uses the full
 * library.
 */
export function openuiLibraryFor(toolNames: Iterable<string> = []): OpenUILibrary {
	const names = new Set(toolNames);
	const included = ALL_COMPONENTS.filter(
		(c) => COMPONENT_REACH.get(c.name) === 'core' && (!GATED[c.name] || GATED[c.name](names))
	);
	const toolFed = listsTool(included, names);
	const key = `${toolFed ? '@Tool:' : ''}${included.map((c) => c.name).join(',')}`;
	let lib = byKey.get(key);
	if (!lib) {
		lib = build(
			included,
			FUNCTIONS.filter((f) => CORE_FUNCTIONS.has(f.name)),
			toolFed
		);
		byKey.set(key, lib);
	}
	return lib;
}
