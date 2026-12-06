/**
 * Tool results an OpenUI program refers to with `@Tool("get_weather")` instead
 * of copying the result's JSON into the program: local models pay for every
 * token they write, and a long copy is where they slip. The renderer resolves
 * the reference against the reply's own tool calls (the AI SDK's tool parts,
 * which the chat already has), so nothing goes back to the server.
 *
 * Shared and server-free: the client renders with it, the tests build parts
 * with it.
 */
import { getContext, setContext } from 'svelte';

/** A UIMessage part, as far as finding tool results goes. */
interface PartLike {
	type?: unknown;
	toolName?: unknown;
	state?: unknown;
	output?: unknown;
}

/**
 * The tool results a reply's programs may refer to: the reply's own parts, in
 * order. Only these: an earlier turn's result (yesterday's weather, the time
 * an hour ago) would show as current.
 */
export interface ToolResultScope {
	parts: ReadonlyArray<unknown>;
	/**
	 * Tool parts of the conversation's earlier messages. Only for showing an image a tool
	 * returned earlier (a re-rendered list keeps its posters); never for `@Tool` data.
	 */
	earlier?: ReadonlyArray<unknown>;
}

/** What a reply's markdown hands its OpenUI programs (see `markdown.svelte`). */
export interface ToolResultsContext {
	readonly scope: ToolResultScope | null;
	/** The reply is still being written: a result may still arrive. */
	readonly streaming: boolean;
}

/**
 * What a reference resolves to while its result may still arrive: the widget
 * shows its loading state. A plain object, as evaluated props are plain data.
 */
export const PENDING_TOOL_RESULT: Readonly<{ __pendingToolResult: true }> = Object.freeze({
	__pendingToolResult: true
});

export function isPendingToolResult(value: unknown): boolean {
	return (
		typeof value === 'object' &&
		value !== null &&
		(value as { __pendingToolResult?: unknown }).__pendingToolResult === true
	);
}

const rec = (v: unknown): Record<string, unknown> | null =>
	typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;

function partToolName(part: PartLike): string | null {
	if (part.type === 'dynamic-tool') return typeof part.toolName === 'string' ? part.toolName : null;
	return typeof part.type === 'string' && part.type.startsWith('tool-') ? part.type.slice(5) : null;
}

function parseJson(text: string): object | null {
	try {
		const value: unknown = JSON.parse(text);
		return typeof value === 'object' && value !== null ? value : null;
	} catch {
		return null;
	}
}

/** Parsed once per output: completed outputs keep their identity while a reply streams. */
const parsed = new WeakMap<object, object | null>();

/**
 * The data in a tool's output, as the model saw it: an MCP result's first JSON
 * text part (a whole part, or its first line when a note follows the JSON),
 * else its `structuredContent`; any other output (a plain tool's) as it is.
 * Null when there is no JSON in it.
 */
export function toolOutputData(output: unknown): unknown {
	const result = rec(output);
	if (!result || !Array.isArray(result.content)) return output ?? null;
	const cached = parsed.get(result);
	if (cached !== undefined) return cached;
	let data: object | null = null;
	for (const item of result.content) {
		const text = rec(item)?.text;
		if (typeof text !== 'string') continue;
		data = parseJson(text) ?? parseJson(text.split('\n', 1)[0]);
		if (data) break;
	}
	data ??= rec(result.structuredContent);
	parsed.set(result, data);
	return data;
}

/** The tool (or tools) calls in `parts`, in call order. */
function toolParts(
	parts: ReadonlyArray<unknown>,
	tools: string | ReadonlyArray<string>
): PartLike[] {
	const names = typeof tools === 'string' ? [tools] : tools;
	return parts.flatMap((raw) => {
		const part = rec(raw) as PartLike | null;
		return part && names.includes(partToolName(part) ?? '') ? [part] : [];
	});
}

/** The data of every successful call of the tool (or tools) in `parts`, in call order. */
export function toolResults(
	parts: ReadonlyArray<unknown>,
	tools: string | ReadonlyArray<string>
): unknown[] {
	const out: unknown[] = [];
	for (const part of toolParts(parts, tools)) {
		if (part.state !== 'output-available') continue;
		if (rec(part.output)?.isError === true) continue;
		const data = toolOutputData(part.output);
		if (data !== null && data !== undefined) out.push(data);
	}
	return out;
}

/**
 * `@Tool(name, n?)`: the n-th (1-based) successful result of `name` in the
 * reply, or without `n` its latest. Undefined when there is none.
 */
export function findToolResult(
	scope: ToolResultScope | null,
	name: string,
	n?: number | null
): unknown {
	if (!scope) return undefined;
	const own = toolResults(scope.parts, name);
	if (typeof n === 'number') return Number.isInteger(n) && n >= 1 ? own[n - 1] : undefined;
	return own[own.length - 1];
}

/**
 * Why `@Tool(name, n?)` found nothing, in plain words that name the cause:
 * “The “now” tool wasn’t called in this reply”.
 */
export function missingToolResultText(
	scope: ToolResultScope | null,
	name: string,
	n?: number | null
): string {
	const tool = `The “${name}” tool`;
	const calls = scope ? toolParts(scope.parts, name) : [];
	if (calls.length === 0) return `${tool} wasn’t called in this reply`;
	const results = toolResults(scope!.parts, name).length;
	if (results === 0) return `${tool} didn’t return a result in this reply`;
	if (typeof n === 'number' && Number.isInteger(n) && n > results) {
		const count = results === 1 ? 'one result' : `${results} results`;
		return `${tool} returned only ${count} in this reply, not ${n}`;
	}
	return `${tool} has no result number ${n} in this reply`;
}

/**
 * What `@Tool(name, n?)` evaluates to in a program: the result; while the
 * reply or the program is still being written, a pending marker (the widget
 * shows its loading state); else it throws, which the renderer lists as an
 * issue in the throw's words.
 */
export function resolveToolReference(
	context: ToolResultsContext | undefined,
	args: { name: string; n?: number | null },
	programStreaming = false
): unknown {
	const result = findToolResult(context?.scope ?? null, args.name, args.n);
	if (result !== undefined) return result;
	if (programStreaming || context?.streaming) return PENDING_TOOL_RESULT;
	throw new Error(missingToolResultText(context?.scope ?? null, args.name, args.n));
}

const KEY = Symbol('openui-tool-results');

export function setToolResultsContext(context: ToolResultsContext): void {
	setContext(KEY, context);
}

/** Undefined outside a chat reply (memory pages, previews): references find nothing there. */
export function getToolResultsContext(): ToolResultsContext | undefined {
	return getContext<ToolResultsContext | undefined>(KEY);
}
