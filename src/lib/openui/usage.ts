/**
 * Which OpenUI components a reply's markdown uses: its ```openui fences parsed
 * the way the renderer parses them (`components/openui/openui-renderer.svelte`:
 * normalized, then the full library). Server-free; the server records it when
 * a reply is saved (`server/db/repo/widget-usage.ts`).
 */
import { createParser } from '@openuidev/lang-core';
import { OPENUI_FENCES, OPENUI_ROOT, openuiLibrary } from './library.js';
import { normalizeOpenUI } from './normalize.js';

export interface ComponentUsage {
	/** Calls of the component in the rendered tree (reachable from root). */
	uses: number;
	/** Parser errors against it: dropped calls (missing or mistyped props) and unknown components. */
	errors: number;
}

const FENCE_LANGUAGES: ReadonlySet<string> = new Set(OPENUI_FENCES);

/** Errors that name a function or the program, not a component call. */
const NON_COMPONENT_ERRORS: ReadonlySet<string> = new Set([
	'unknown-function',
	'query-cycle',
	'no-root'
]);

let schema: ReturnType<typeof openuiLibrary.toJSONSchema> | undefined;

/**
 * The bodies of the markdown's OpenUI fences (CommonMark fences: up to three
 * spaces of indent, ``` or ~~~, closed by the same run or the end of the text).
 * Fences nested in another fence are its content, not fences.
 */
export function openuiFences(markdown: string): string[] {
	const bodies: string[] = [];
	let open: { marker: string; lines: string[] | null } | null = null;
	for (const line of markdown.split('\n')) {
		if (open) {
			const close = /^ {0,3}(`{3,}|~{3,})\s*$/.exec(line);
			if (close && close[1][0] === open.marker[0] && close[1].length >= open.marker.length) {
				if (open.lines) bodies.push(open.lines.join('\n'));
				open = null;
			} else open.lines?.push(line);
			continue;
		}
		const start = /^ {0,3}(`{3,}|~{3,})\s*([^\s`]*)/.exec(line);
		if (!start) continue;
		const language = start[2].toLowerCase();
		open = { marker: start[1], lines: FENCE_LANGUAGES.has(language) ? [] : null };
	}
	// An unclosed fence runs to the end, as markdown renders it.
	if (open?.lines) bodies.push(open.lines.join('\n'));
	return bodies;
}

function add(usage: Map<string, ComponentUsage>, name: string, key: keyof ComponentUsage): void {
	const entry = usage.get(name) ?? { uses: 0, errors: 0 };
	entry[key]++;
	usage.set(name, entry);
}

/**
 * Counts component calls in a parse tree: element nodes, and the component
 * calls left as expressions in dynamic props (`@Each(…, ListItem(…))`).
 * Other calls (functions, builtins) only have their arguments walked.
 */
function walk(value: unknown, usage: Map<string, ComponentUsage>): void {
	if (Array.isArray(value)) {
		for (const item of value) walk(item, usage);
		return;
	}
	if (typeof value !== 'object' || value === null) return;
	const node = value as Record<string, unknown>;
	if (node.type === 'element' && typeof node.typeName === 'string') {
		add(usage, node.typeName, 'uses');
		walk(node.props, usage);
		return;
	}
	if (node.k === 'Comp' && typeof node.name === 'string') {
		// Builtins (`@Each`) and library functions are calls too, but not components.
		if (Object.hasOwn(openuiLibrary.components, node.name)) add(usage, node.name, 'uses');
		// `mappedProps` repeats `args` by name.
		walk(node.args, usage);
		return;
	}
	for (const child of Object.values(node)) walk(child, usage);
}

/** Component usage across every OpenUI fence in `markdown`, by component name. */
export function scanOpenUIUsage(markdown: string): Map<string, ComponentUsage> {
	const usage = new Map<string, ComponentUsage>();
	if (!markdown.includes('openui')) return usage;
	for (const body of openuiFences(markdown)) {
		schema ??= openuiLibrary.toJSONSchema();
		let result;
		try {
			result = createParser(schema, OPENUI_ROOT).parse(normalizeOpenUI(body, schema));
		} catch {
			continue;
		}
		walk(result.root, usage);
		for (const error of result.meta.errors) {
			if (error.severity === 'warning' || NON_COMPONENT_ERRORS.has(error.code)) continue;
			if (error.component) add(usage, error.component, 'errors');
		}
	}
	return usage;
}
