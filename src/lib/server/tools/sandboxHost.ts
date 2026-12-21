import { asSchema, type Tool, type ToolExecutionOptions } from 'ai';
import { AGENT_RUN_TOOLS } from '$lib/agent-run-tool.js';
import { ASK_USER_TOOL } from '$lib/ask-user.js';
import { CODE_EXEC_TOOL, type NestedToolCall } from '$lib/code-exec-tool.js';
import { PROPOSE_CODING_TASK_TOOL } from '$lib/coding-task-proposal.js';
import { RUN_SUBAGENT_TOOL } from '$lib/subagent-tool.js';
import { runWithSandboxHost } from './call-context.js';
import type { RunScope } from './runScope.js';
import { SEARCH_TOOLS_NAME } from './toolSearch.js';

/**
 * Lets a code_exec script call the turn's other tools (`await callTool(name, args)`), so a
 * model can fetch data, reshape it in code and pass it on without copying values by hand.
 *
 * The script calls the turn's own wrapped tools (registry.ts), so it reaches exactly what
 * the turn could call directly, with the same allowlist, privacy tainting, attachment
 * handling and usage tracking. `installSandboxHost` puts a factory in the call context
 * around code_exec's execute; code-exec.ts makes one host per run from it.
 */

/** Tools a script may not call: they talk to the user, start work or recurse. */
const BLOCKED = new Set<string>([
	CODE_EXEC_TOOL,
	ASK_USER_TOOL,
	PROPOSE_CODING_TASK_TOOL,
	RUN_SUBAGENT_TOOL,
	SEARCH_TOOLS_NAME,
	...AGENT_RUN_TOOLS
]);
/** The canvas is UI the user watches: scripts may only read it. */
export const BOARD_READ_TOOLS: ReadonlySet<string> = new Set([
	'canvas_get_board',
	'canvas_screenshot'
]);

export const DEFAULT_MAX_TOOL_CALLS = 50;
export const MAX_MAX_TOOL_CALLS = 200;
/** Nested calls of one run in flight at once; more wait their turn. */
const MAX_IN_FLIGHT = 4;
/** Largest result handed into a sandbox, before the memory-based cap. */
const MAX_RESULT_BYTES = 5 * 1024 * 1024;
const LIST_LIMIT = 30;
const INPUT_PREVIEW = 500;
const RESULT_PREVIEW = 200;
const ERROR_PREVIEW = 200;
/** The chat's copy of a run's calls stays small; past this, entries lose their details. */
const TOOL_CALLS_BUDGET = 20 * 1024;

export const CALL_TOOL_HINT =
	"Scripts can call the chat's other tools: `await callTool(name, args)` (JSON results come back parsed). " +
	'Find tools with `listTools(query)`, inputs with `describeTool(name)`, result fields with `shape(value)`. ' +
	"Use it to filter, combine or reuse tool output and return only what's needed. " +
	'`await` works at top level; `return` the result.';

export interface ToolCatalogView {
	tools: Record<string, Tool>;
	toolToServer: Record<string, string>;
}

export interface SandboxHostOptions {
	scope: RunScope;
	maxCalls: number;
	/** The sandbox's memory, which caps how big a result may be handed in. */
	memoryMb: number;
	/** code_exec's own toolCallId; nested calls are `<parent>:<n>`. */
	parentToolCallId?: string;
}

export interface SandboxToolHost {
	/** Calls a tool; resolves with its result as JSON (what the sandbox parses). */
	call(name: string, input: unknown): Promise<string>;
	list(query?: string): unknown[];
	describe(name: string): unknown;
	/** "Tool calls (3): …" for the model; empty without calls. */
	trace(): string;
	calls(): NestedToolCall[];
}

export type SandboxHostFactory = (opts: SandboxHostOptions) => SandboxToolHost;

const expired = new WeakSet<SandboxHostFactory>();

/** After this, `isLiveFactory` is false: the run it was made for is over. */
export function expireFactory(factory: SandboxHostFactory): void {
	expired.add(factory);
}

export function isLiveFactory(
	factory: SandboxHostFactory | undefined
): factory is SandboxHostFactory {
	return factory !== undefined && !expired.has(factory);
}

export function isBlocked(name: string, server: string | undefined): boolean {
	return BLOCKED.has(name) || (server === 'board' && !BOARD_READ_TOOLS.has(name));
}

function firstSentence(text: unknown): string {
	if (typeof text !== 'string') return '';
	const line = text.trim().split('\n')[0] ?? '';
	const end = line.search(/[.!?](\s|$)/);
	return (end >= 0 ? line.slice(0, end + 1) : line).slice(0, 200);
}

function cut(text: string, max: number): string {
	return text.length > max ? `${text.slice(0, max)}…` : text;
}

function messageOf(e: unknown): string {
	return e instanceof Error ? e.message : String(e);
}

function isErrorResult(result: unknown): boolean {
	return (
		typeof result === 'object' &&
		result !== null &&
		(result as { isError?: unknown }).isError === true
	);
}

interface ContentPart {
	type?: unknown;
	text?: unknown;
	mimeType?: unknown;
}

function contentOf(result: unknown): ContentPart[] | null {
	if (!result || typeof result !== 'object') return null;
	const content = (result as { content?: unknown }).content;
	return Array.isArray(content) ? (content as ContentPart[]) : null;
}

function joinText(content: ContentPart[]): string {
	return content
		.filter((p) => p?.type === 'text' && typeof p.text === 'string')
		.map((p) => p.text as string)
		.join('\n');
}

function serialize(value: unknown, label: string): string {
	let json: string | undefined;
	try {
		json = JSON.stringify(value);
	} catch {
		throw new Error(`${label} returned a value that isn't JSON`);
	}
	return json ?? 'null';
}

/**
 * Turns what a tool returned into the JSON a script receives: `structuredContent`, else a
 * single JSON object/array text parsed, else the text; other parts become stubs (no bytes).
 * Too-large results are refused before anything is serialized or handed in.
 */
export function convertToolResult(raw: unknown, label: string, capBytes: number): string {
	const capMb = (capBytes / 1024 / 1024).toFixed(1);
	const tooBig = (bytes: number) =>
		new Error(
			`${label} returned ${(bytes / 1024 / 1024).toFixed(1)}MB, more than this sandbox takes (${capMb}MB). ` +
				'Ask the tool for less (filters, limits) or raise memoryMb.'
		);
	const content = contentOf(raw);
	if (!content) {
		const json = serialize(raw, label);
		const bytes = Buffer.byteLength(json, 'utf-8');
		if (bytes > capBytes) throw tooBig(bytes);
		return json;
	}
	// Cheap check first: never stringify something that can't fit anyway.
	const chars = content.reduce((n, p) => n + (typeof p?.text === 'string' ? p.text.length : 0), 0);
	if (chars > capBytes) throw tooBig(chars);
	const structured = (raw as { structuredContent?: unknown }).structuredContent;
	let value: unknown;
	if (structured !== undefined) {
		value = structured;
	} else {
		const texts = content.filter((p) => p?.type === 'text' && typeof p.text === 'string');
		const others = content.filter((p) => p?.type !== 'text');
		const only = texts.length === 1 && others.length === 0 ? (texts[0].text as string) : null;
		const trimmed = only?.trim() ?? '';
		if (only !== null && (trimmed.startsWith('{') || trimmed.startsWith('['))) {
			try {
				value = JSON.parse(trimmed);
			} catch {
				value = only;
			}
		} else if (others.length === 0) {
			value = joinText(content);
		} else {
			value = content.map((p) =>
				p?.type === 'text' ? p.text : { type: p?.type, mimeType: p?.mimeType }
			);
		}
	}
	const json = serialize(value, label);
	const bytes = Buffer.byteLength(json, 'utf-8');
	if (bytes > capBytes) throw tooBig(bytes);
	return json;
}

function isAsyncIterable(value: unknown): value is AsyncIterable<unknown> {
	return (
		value != null && typeof (value as AsyncIterable<unknown>)[Symbol.asyncIterator] === 'function'
	);
}

/** A tool's execute may stream (async iterable): its last value is the result. */
async function settle(result: unknown): Promise<unknown> {
	if (!isAsyncIterable(result)) return result;
	let last: unknown;
	for await (const value of result) last = value;
	return last;
}

/** Runs at most `limit` tasks at once, the rest in order. */
class Gate {
	#active = 0;
	readonly #waiting: Array<() => void> = [];
	constructor(private readonly limit: number) {}
	async acquire(): Promise<void> {
		if (this.#active < this.limit) {
			this.#active++;
			return;
		}
		await new Promise<void>((resolve) => this.#waiting.push(resolve));
	}
	release(): void {
		const next = this.#waiting.shift();
		if (next) next();
		else this.#active--;
	}
}

export function createSandboxHostFactory(
	catalog: ToolCatalogView,
	{
		onChange,
		outerOptions
	}: {
		/** Called after every change of the run's calls (start, finish). */
		onChange?: (calls: NestedToolCall[]) => void;
		/** code_exec's own execute options, handed on to nested calls. */
		outerOptions?: Partial<ToolExecutionOptions<unknown>>;
	} = {}
): SandboxHostFactory {
	return ({ scope, maxCalls, memoryMb, parentToolCallId }) => {
		const records: NestedToolCall[] = [];
		const gate = new Gate(MAX_IN_FLIGHT);
		const capBytes = Math.min(MAX_RESULT_BYTES, (memoryMb * 1024 * 1024) / 4);
		const parent = parentToolCallId ?? outerOptions?.toolCallId ?? 'code';
		const changed = () => onChange?.(records.map((r) => ({ ...r })));
		const visible = () =>
			Object.keys(catalog.tools).filter(
				(name) => !isBlocked(name, catalog.toolToServer[name]) && catalog.tools[name]?.execute
			);
		// Calls still running when the run is stopped end as "stopped".
		scope.onAbort(() => {
			let any = false;
			for (const r of records) {
				if (r.status !== 'running') continue;
				r.status = 'stopped';
				r.durationMs = Date.now() - r.startedAt;
				any = true;
			}
			if (any) changed();
		});

		return {
			async call(name, input) {
				const server = catalog.toolToServer[name];
				const label = `${server ?? 'tool'}/${name}`;
				if (isBlocked(name, server)) {
					throw new Error(`${name} can't be called from code; call it directly.`);
				}
				const tool = catalog.tools[name];
				if (!tool?.execute) {
					throw new Error(`Unknown tool "${name}". Find tools with listTools(query).`);
				}
				if (records.length >= maxCalls) {
					throw new Error(
						`Tool call limit reached (${maxCalls}); return what you have or raise maxToolCalls.`
					);
				}
				if (scope.aborted) throw new Error(`Execution stopped: ${scope.reason}`);
				const record: NestedToolCall = {
					id: `${parent}:${records.length + 1}`,
					tool: name,
					server: server ?? '',
					status: 'running',
					startedAt: Date.now(),
					input: cut(serializeInput(input), INPUT_PREVIEW)
				};
				records.push(record);
				changed();
				let acquired = false;
				try {
					await scope.race(gate.acquire().then(() => void (acquired = true)));
					const execute = tool.execute.bind(tool) as (
						input: unknown,
						options: ToolExecutionOptions<unknown>
					) => unknown;
					const raw = await scope.race(
						settle(
							execute(input, {
								...outerOptions,
								messages: outerOptions?.messages ?? [],
								toolCallId: record.id,
								abortSignal: scope.signal
							} as ToolExecutionOptions<unknown>)
						)
					);
					if (isErrorResult(raw)) {
						const text = joinText(contentOf(raw) ?? []).replace(/^error:\s*/i, '');
						throw new Error(`[${label}] ${text || 'the tool reported an error'}`);
					}
					const json = convertToolResult(raw, label, capBytes);
					record.status = 'done';
					record.preview = cut(json, RESULT_PREVIEW);
					return json;
				} catch (e) {
					const message = messageOf(e);
					record.status = scope.aborted ? 'stopped' : 'failed';
					record.error = cut(message.replace(/^\[[^\]]*\]\s*/, ''), ERROR_PREVIEW);
					// Thrown by the tool wrapper with its own "[server/tool]" prefix: keep that one.
					throw new Error(message.startsWith('[') ? message : `[${label}] ${message}`, {
						cause: e
					});
				} finally {
					if (record.durationMs === undefined) record.durationMs = Date.now() - record.startedAt;
					if (acquired) gate.release();
					changed();
				}
			},
			list(query) {
				const q = query?.trim().toLowerCase() ?? '';
				const matches = visible()
					.map((name) => ({
						name,
						server: catalog.toolToServer[name] ?? '',
						description: firstSentence(catalog.tools[name].description)
					}))
					.filter(
						(t) =>
							!q ||
							t.name.toLowerCase().includes(q) ||
							t.server.toLowerCase().includes(q) ||
							t.description.toLowerCase().includes(q)
					);
				if (matches.length <= LIST_LIMIT) return matches;
				return [
					...matches.slice(0, LIST_LIMIT),
					{ more: matches.length - LIST_LIMIT, hint: 'narrow the query' }
				];
			},
			describe(name) {
				const tool = catalog.tools[name];
				if (!tool || isBlocked(name, catalog.toolToServer[name])) return null;
				let inputSchema: unknown = null;
				try {
					const schema = asSchema(tool.inputSchema as never).jsonSchema as unknown;
					// MCP tools' schemas are plain objects; a lazily resolved one isn't shown.
					if (schema && typeof (schema as PromiseLike<unknown>).then !== 'function') {
						inputSchema = schema;
					}
				} catch {
					// a schema that can't be shown is no reason to fail the script
				}
				return {
					name,
					server: catalog.toolToServer[name] ?? '',
					description: typeof tool.description === 'string' ? tool.description : '',
					inputSchema,
					example:
						"const data = await callTool('" +
						name +
						"', {/* args */}); console.log(shape(data)); return data;"
				};
			},
			trace() {
				return formatTrace(records);
			},
			calls() {
				return records.map((r) => ({ ...r }));
			}
		};
	};
}

function serializeInput(input: unknown): string {
	try {
		return JSON.stringify(input) ?? '';
	} catch {
		return String(input);
	}
}

/** "Tool calls (5): ha/get_states ×1, ha/call_service ×4 – failed: ha/call_service ×1 (reason)" */
export function formatTrace(records: readonly NestedToolCall[]): string {
	if (records.length === 0) return '';
	const label = (r: NestedToolCall) => (r.server ? `${r.server}/${r.tool}` : r.tool);
	const counts = new Map<string, number>();
	for (const r of records) counts.set(label(r), (counts.get(label(r)) ?? 0) + 1);
	const all = [...counts].map(([name, n]) => `${name} ×${n}`).join(', ');
	const failedCounts = new Map<string, number>();
	const reasons: string[] = [];
	for (const r of records) {
		if (r.status === 'done') continue;
		failedCounts.set(label(r), (failedCounts.get(label(r)) ?? 0) + 1);
		const reason = cut(r.error ?? r.status, 120);
		if (reasons.length < 3 && !reasons.includes(reason)) reasons.push(reason);
	}
	if (failedCounts.size === 0) return `Tool calls (${records.length}): ${all}`;
	const failed = [...failedCounts].map(([name, n]) => `${name} ×${n}`).join(', ');
	return `Tool calls (${records.length}): ${all} – failed: ${failed} (${reasons.join('; ')})`;
}

/** Drops details from the latest entries until the list fits the chat's budget. */
export function boundToolCalls(calls: NestedToolCall[]): NestedToolCall[] {
	const out = calls.map((c) => ({ ...c }));
	let size = JSON.stringify(out).length;
	for (let i = out.length - 1; i >= 0 && size > TOOL_CALLS_BUDGET; i--) {
		const { input, preview, error, ...lean } = out[i];
		if (input === undefined && preview === undefined && error === undefined) continue;
		out[i] = lean;
		size = JSON.stringify(out).length;
	}
	return out;
}

/** What the chat gets while a script runs: no inputs, results or errors yet. */
function leanCalls(calls: NestedToolCall[]): NestedToolCall[] {
	return calls.map(({ id, tool, server, status, startedAt, durationMs }) => ({
		id,
		tool,
		server,
		status,
		startedAt,
		...(durationMs !== undefined ? { durationMs } : {})
	}));
}

const INSTALLED = Symbol('sandboxHostInstalled');

/**
 * Lets the turn's code_exec scripts call its other tools, and streams the calls they make
 * to the chat: every change is yielded as a preliminary result (the AI SDK streams those
 * to the UI and keeps them out of the model's step), and the last yield – the final
 * output – carries the full list next to `content`. The model only ever sees `content`.
 * Idempotent; a catalog without code_exec is left alone.
 */
export function installSandboxHost(catalog: ToolCatalogView): void {
	const exec = catalog.tools[CODE_EXEC_TOOL] as (Tool & { [INSTALLED]?: true }) | undefined;
	if (!exec?.execute || exec[INSTALLED]) return;
	const run = exec.execute.bind(exec) as (
		input: unknown,
		options: ToolExecutionOptions<unknown>
	) => Promise<unknown>;
	// A plain function starts the run: entering the call context inside an async
	// generator's body leaks it into the caller's later code on Node's async-hooks
	// AsyncLocalStorage. Only the streaming part is a generator.
	function execute(input: unknown, options: ToolExecutionOptions<unknown>): AsyncIterable<unknown> {
		let latest: NestedToolCall[] = [];
		let wake: () => void = () => {};
		let changed = new Promise<void>((resolve) => (wake = resolve));
		const factory = createSandboxHostFactory(catalog, {
			outerOptions: options,
			onChange: (calls) => {
				latest = calls;
				wake();
			}
		});
		const done = runWithSandboxHost(factory, () => run(input, options)).then(
			(result) => ({ ok: true as const, result }),
			(error: unknown) => ({ ok: false as const, error })
		);
		// Defense in depth: once this run is over its factory makes no more hosts, so a
		// context that outlives it can never hand its tools to another script.
		void done.then(() => expireFactory(factory));
		return (async function* stream() {
			for (;;) {
				const settled = await Promise.race([changed.then(() => null), done]);
				if (settled) {
					// code-exec.ts settles only after its run scope is gone, so `latest` is final.
					const final = settled.ok
						? settled.result
						: {
								content: [{ type: 'text', text: `error: ${messageOf(settled.error)}` }],
								isError: true
							};
					const toolCalls = boundToolCalls(latest);
					yield toolCalls.length > 0 && final && typeof final === 'object'
						? { ...final, toolCalls }
						: final;
					return;
				}
				changed = new Promise<void>((resolve) => (wake = resolve));
				yield { content: [], toolCalls: leanCalls(latest) };
			}
		})();
	}
	catalog.tools[CODE_EXEC_TOOL] = {
		...exec,
		description: `${exec.description ?? ''}\n\n${CALL_TOOL_HINT}`,
		execute,
		[INSTALLED]: true
	} as unknown as Tool;
}
