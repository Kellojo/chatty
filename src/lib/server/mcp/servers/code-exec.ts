import ivm from 'isolated-vm';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { CODE_EXEC_TOOL } from '$lib/code-exec-tool.js';
import type { CallerContext } from '../types.js';
import { createLogger } from '../../logger.js';
import { resolveInsideRealSync } from '../../safePath.js';
import {
	currentSandboxHost,
	currentToolCallId,
	runOutsideToolCall
} from '../../tools/call-context.js';
import { RunScope } from '../../tools/runScope.js';
import {
	DEFAULT_MAX_TOOL_CALLS,
	MAX_MAX_TOOL_CALLS,
	isLiveFactory,
	type SandboxHostFactory,
	type SandboxToolHost
} from '../../tools/sandboxHost.js';
import { err, text } from './shared.js';

const MAX_OUTPUT = 64 * 1024; // 64KB
const MAX_TIMEOUT = 30000; // 30 seconds
const MAX_MEMORY = 256; // 256MB (the process can grow to a few times this)
const DEFAULT_TIMEOUT = 5000; // 5 seconds
const DEFAULT_MEMORY = 128; // 128MB
const MIN_TIMEOUT = 100; // 100ms
/** isolated-vm's own floor; smaller limits are silently raised. */
const MIN_MEMORY = 8; // 8MB
/** How long a script that calls tools may run in all, waiting on them included. */
const DEFAULT_WALL_TIMEOUT = 30000; // 30 seconds
const MAX_WALL_TIMEOUT = 120000; // 2 minutes
const MAX_CONCURRENT = 4;
/** Largest file readFile/writeFile move between host and sandbox. */
const MAX_FILE_BYTES = 5 * 1024 * 1024; // 5MB
/** Most one run may write in all, so a loop can't fill the disk the database is on. */
const MAX_WRITTEN_BYTES = 50 * 1024 * 1024; // 50MB

const log = createLogger('mcp:code-exec');

/** Formats the script's result inside the isolate, so any value comes out as a string. */
const FORMAT_RESULT = `(() => {
	const r = globalThis.__result;
	if (r === undefined) return undefined;
	if (typeof r === 'string') return r;
	try { return JSON.stringify(r) ?? String(r); } catch { return String(r); }
})()`;

/** console.* inside the sandbox, so agents get terminal-style output without knowing `log`. */
const CONSOLE_BOOTSTRAP = `
globalThis.console = {
	log: (...args) => log(...args),
	info: (...args) => log(...args),
	warn: (...args) => log(...args),
	error: (...args) => log(...args),
	debug: (...args) => log(...args)
};`;

/**
 * `shape(value)`: a compact sketch of a value's structure (keys, types, the first array
 * element), so a model can see what a tool returned before writing code against it.
 */
const SHAPE_BOOTSTRAP = `
globalThis.shape = function shape(value, depth = 3) {
	const sketch = (v, d) => {
		if (v === null) return 'null';
		if (Array.isArray(v)) {
			if (v.length === 0) return 'Array(0)';
			return 'Array(' + v.length + ') of ' + (d > 0 ? sketch(v[0], d - 1) : '…');
		}
		if (typeof v === 'string') {
			const s = v.length > 40 ? v.slice(0, 40) + '…' : v;
			return 'string ' + JSON.stringify(s);
		}
		if (typeof v !== 'object') return typeof v;
		const keys = Object.keys(v);
		if (d <= 0) return '{…' + keys.length + ' keys}';
		const shown = keys.slice(0, 12).map((k) => k + ': ' + sketch(v[k], d - 1));
		if (keys.length > 12) shown.push('…' + (keys.length - 12) + ' more');
		return '{' + shown.join(', ') + '}';
	};
	return sketch(value, depth);
};`;

/** The tool globals, over the host's async callbacks; values cross as JSON strings. */
const TOOLS_BOOTSTRAP = `
globalThis.callTool = async (name, args) => {
	const json = await __callTool.apply(undefined, [String(name), JSON.stringify(args ?? {})], {
		arguments: { copy: true },
		result: { promise: true, copy: true }
	});
	const value = JSON.parse(json);
	globalThis.__lastResult = { tool: String(name), value };
	return value;
};
globalThis.listTools = (query) => JSON.parse(__listTools(query == null ? '' : String(query)));
globalThis.describeTool = (name) => JSON.parse(__describeTool(String(name)));`;

let activeExecutions = 0;

function validateWorkspaceDir(workspaceDir: string | null): string {
	if (workspaceDir == null || workspaceDir === '') {
		throw new Error('workspace directory is not configured');
	}
	return path.resolve(workspaceDir);
}

function messageOf(e: unknown): string {
	return e instanceof Error ? e.message : String(e);
}

/** What a classic script says about top-level `await` or `return` (fine in a function body). */
const NEEDS_FUNCTION =
	/await is only valid|Unexpected reserved word|await.*top level|Illegal return/i;

/**
 * Compiles the script; a script using top-level `await` or `return` (a classic script
 * can't) is compiled again as the body of an async function, on the same lines, so a
 * model that writes `await callTool(…)` at top level doesn't lose a round trip.
 */
async function compile(
	isolate: ivm.Isolate,
	code: string
): Promise<{ script: ivm.Script; wrapped: boolean }> {
	try {
		return { script: await isolate.compileScript(code), wrapped: false };
	} catch (e) {
		if (!(e instanceof SyntaxError) && !/SyntaxError/.test(messageOf(e))) throw e;
		if (!NEEDS_FUNCTION.test(messageOf(e))) throw e;
		try {
			return {
				script: await isolate.compileScript(`(async () => {${code}\n})()`),
				wrapped: true
			};
		} catch {
			throw e;
		}
	}
}

export function createCodeExecServer(ctx: CallerContext): McpServer {
	const server = new McpServer({ name: 'ai-chat-code-exec', version: '0.1.0' });

	async function executeInSandbox(
		code: string,
		limits: { timeoutMs: number; memoryMb: number; wallTimeoutMs?: number; maxToolCalls: number },
		requestSignal: AbortSignal | undefined,
		call: { factory: SandboxHostFactory | undefined; toolCallId: string | undefined }
	): Promise<CallToolResult> {
		const { timeoutMs, memoryMb } = limits;
		const { factory } = call;
		let isolate: ivm.Isolate | undefined;
		// Only a call that took a slot may give one back. Decrementing on the early
		// returns below drove the counter negative and disabled the cap.
		let acquired = false;
		// Without tools a script can only wait on itself: keep the old single limit.
		const wallMs = factory
			? Math.max(limits.wallTimeoutMs ?? DEFAULT_WALL_TIMEOUT, timeoutMs)
			: timeoutMs;
		const scope = new RunScope(
			[
				{ signal: requestSignal, reason: 'cancelled' },
				{ signal: ctx.signal, reason: 'cancelled' }
			],
			wallMs
		);
		let host: SandboxToolHost | undefined;
		const logs: string[] = [];
		const withTrace = (output: string): string => {
			const trace = host?.trace();
			return trace ? `${output}\n\n${trace}` : output;
		};
		const consoleOutput = () => (logs.length > 0 ? `Console output:\n${logs.join('\n')}\n\n` : '');

		try {
			const workspaceDir = validateWorkspaceDir(ctx.workspaceDir);
			// A fresh conversation has no workspace dir yet; the real-path checks in
			// readFile/writeFile need the root to exist.
			await fsp.mkdir(workspaceDir, { recursive: true });

			if (activeExecutions >= MAX_CONCURRENT) {
				return err(
					`Too many concurrent executions (max ${MAX_CONCURRENT}): other scripts are still running or waiting on tools. ` +
						'Retry in a few seconds, or call the tool directly.'
				);
			}
			activeExecutions++;
			acquired = true;
			if (scope.aborted) return err(`Execution stopped: ${scope.reason}`);

			const created = new ivm.Isolate({
				memoryLimit: memoryMb,
				// Some allocations (a growing Map) blow past the limit in a way V8 can't unwind.
				// Without this handler that aborts the whole server. The run never settles then,
				// so the scope has to end it.
				onCatastrophicError: (message) => {
					log.error('Sandbox ran out of memory', { user: ctx.userId, message });
					scope.abort('out of memory');
				}
			});
			isolate = created;
			// Stopping the run ends the script wherever it is, a busy loop included.
			scope.onAbort(() => {
				if (!created.isDisposed) created.dispose();
			});
			const context = await created.createContext();
			const jail = context.global;

			await jail.set('workspaceDir', workspaceDir);

			await jail.set(
				'readFile',
				new ivm.Callback((relPath: string) => {
					const abs = resolveInsideRealSync(workspaceDir, relPath);
					if (!abs) throw new Error('path escapes workspace root');
					const stat = fs.lstatSync(abs);
					if (stat.isSymbolicLink()) {
						throw new Error('accessing symlinks is not allowed');
					}
					// The isolate's memory limit doesn't cover the host-side copy.
					if (stat.size > MAX_FILE_BYTES) {
						throw new Error(`file too large (max ${MAX_FILE_BYTES / 1024 / 1024}MB)`);
					}
					return fs.readFileSync(abs, 'utf-8');
				})
			);

			let writtenBytes = 0;
			await jail.set(
				'writeFile',
				new ivm.Callback((relPath: string, content: string) => {
					const abs = resolveInsideRealSync(workspaceDir, relPath);
					if (!abs) throw new Error('path escapes workspace root');
					if (typeof content !== 'string') throw new Error('content must be a string');
					const bytes = Buffer.byteLength(content, 'utf-8');
					if (bytes > MAX_FILE_BYTES) {
						throw new Error(`content too large (max ${MAX_FILE_BYTES / 1024 / 1024}MB)`);
					}
					if (writtenBytes + bytes > MAX_WRITTEN_BYTES) {
						throw new Error(`a run can write ${MAX_WRITTEN_BYTES / 1024 / 1024}MB in all`);
					}
					writtenBytes += bytes;
					// Same rule as readFile: never write through a symlink, even one
					// that points inside the workspace.
					if (fs.lstatSync(abs, { throwIfNoEntry: false })?.isSymbolicLink()) {
						throw new Error('accessing symlinks is not allowed');
					}
					fs.mkdirSync(path.dirname(abs), { recursive: true });
					fs.writeFileSync(abs, content, 'utf-8');
				})
			);

			// Logs live in host memory, outside the isolate's limit: stop collecting
			// once they exceed what the output can hold anyway (it's truncated below).
			let logChars = 0;
			const formatArg = (a: unknown): string => {
				if (typeof a === 'string') return a;
				try {
					return JSON.stringify(a) ?? String(a);
				} catch {
					return String(a);
				}
			};
			await jail.set(
				'log',
				new ivm.Callback((...args: unknown[]) => {
					if (logChars > MAX_OUTPUT) return;
					const line = args.map(formatArg).join(' ');
					logChars += line.length + 1;
					logs.push(line);
				})
			);

			let bootstrap = CONSOLE_BOOTSTRAP + SHAPE_BOOTSTRAP;
			if (factory) {
				const runHost = factory({
					scope,
					maxCalls: limits.maxToolCalls,
					memoryMb,
					parentToolCallId: call.toolCallId
				});
				host = runHost;
				// A Reference, not a Callback: only `apply` with `result.promise` hands a host
				// promise to the isolate.
				await jail.set(
					'__callTool',
					new ivm.Reference((name: unknown, argsJson: unknown) => {
						// A script can call this directly; an array would slip past the blocked tools.
						if (typeof name !== 'string' || typeof argsJson !== 'string') {
							throw new Error('callTool takes a tool name and its arguments');
						}
						const pending = runHost.call(name, JSON.parse(argsJson));
						// The isolate gets the rejection; don't also report it as unhandled here.
						pending.catch(() => undefined);
						return pending;
					})
				);
				await jail.set(
					'__listTools',
					new ivm.Callback((query: string) => JSON.stringify(runHost.list(query || undefined)))
				);
				await jail.set(
					'__describeTool',
					new ivm.Callback((name: string) => JSON.stringify(runHost.describe(name) ?? null))
				);
				bootstrap += TOOLS_BOOTSTRAP;
			}
			await (await created.compileScript(bootstrap)).run(context);

			const { script, wrapped } = await compile(created, code);
			let result: unknown;
			try {
				// `promise` awaits a returned promise; ivm's own timeout only covers the
				// synchronous part, so the scope's wall timer bounds the rest.
				const ref = await scope.race(
					script.run(context, { timeout: timeoutMs, promise: true, reference: true })
				);
				await jail.set('__result', ref.derefInto());
				result = await scope.race(context.eval(FORMAT_RESULT, { timeout: timeoutMs }));
			} catch (e) {
				if (scope.aborted) throw e;
				// Show the last tool result's shape, so the next attempt can use its real fields.
				let lastShape = '';
				if (host && host.calls().length > 0 && !created.isDisposed) {
					try {
						const sketch = await context.eval(
							`globalThis.__lastResult ? globalThis.__lastResult.tool + ': ' + shape(globalThis.__lastResult.value) : ''`,
							{ timeout: timeoutMs }
						);
						if (typeof sketch === 'string' && sketch) lastShape = `\nLast tool result (${sketch})`;
					} catch {
						// the sketch is a hint; its failure isn't the script's
					}
				}
				throw new Error(`${messageOf(e)}${lastShape}`, { cause: e });
			}

			let output = consoleOutput();
			if (result !== undefined) {
				output += `Result: ${String(result)}`;
			} else if (wrapped) {
				output +=
					'(Ran as an async function because of top-level await/return – use `return` for a result.)';
			}

			if (output.length > MAX_OUTPUT) {
				output = output.slice(0, MAX_OUTPUT) + '\n... truncated';
			}

			return text(withTrace(output || 'Code executed successfully (no output)'));
		} catch (e) {
			const prefix = consoleOutput();
			const body = scope.aborted
				? `Execution stopped: ${scope.reason}.`
				: `Execution failed: ${messageOf(e)}`;
			const output =
				prefix.length > MAX_OUTPUT ? prefix.slice(0, MAX_OUTPUT) + '\n... truncated\n\n' : prefix;
			return err(withTrace(`${body}${output ? `\n\n${output.trimEnd()}` : ''}`));
		} finally {
			// Stops pending tool calls (they end as "stopped") before the result goes out.
			if (!scope.aborted) scope.abort('finished');
			scope.dispose();
			if (acquired) activeExecutions--;
			if (isolate) {
				try {
					if (!isolate.isDisposed) isolate.dispose();
				} catch {
					// ignore disposal errors
				}
			}
		}
	}

	server.registerTool(
		CODE_EXEC_TOOL,
		{
			description:
				'Run modern JavaScript in an isolated sandbox. Output via console.log/console.error; the last expression is the result (awaited if a promise). ' +
				'NOT Node.js: no process, require, import, global, Buffer, fetch or network. ' +
				'Workspace files only via the globals readFile(path): string and writeFile(path, content: string), paths relative to the workspace.',
			inputSchema: {
				code: z.string().describe('JavaScript code to execute'),
				timeoutMs: z
					.number()
					.int()
					.min(MIN_TIMEOUT)
					.max(MAX_TIMEOUT)
					.optional()
					.describe(`Limit in ms for code that runs without awaiting (default ${DEFAULT_TIMEOUT})`),
				wallTimeoutMs: z
					.number()
					.int()
					.min(MIN_TIMEOUT)
					.max(MAX_WALL_TIMEOUT)
					.optional()
					.describe(
						`Limit in ms for the whole run, including waiting on callTool (default ${DEFAULT_WALL_TIMEOUT}, max ${MAX_WALL_TIMEOUT})`
					),
				maxToolCalls: z
					.number()
					.int()
					.min(1)
					.max(MAX_MAX_TOOL_CALLS)
					.optional()
					.describe(`Most callTool calls one run may make (default ${DEFAULT_MAX_TOOL_CALLS})`),
				memoryMb: z
					.number()
					.int()
					.min(MIN_MEMORY)
					.max(MAX_MEMORY)
					.optional()
					.describe(`Memory limit in MB (default ${DEFAULT_MEMORY})`)
			}
		},
		async (
			{
				code,
				timeoutMs = DEFAULT_TIMEOUT,
				memoryMb = DEFAULT_MEMORY,
				wallTimeoutMs,
				maxToolCalls = DEFAULT_MAX_TOOL_CALLS
			},
			extra
		) => {
			const found = currentSandboxHost();
			const call = {
				factory: isLiveFactory(found) ? found : undefined,
				toolCallId: currentToolCallId()
			};
			return runOutsideToolCall(() =>
				executeInSandbox(
					code,
					{ timeoutMs, memoryMb, wallTimeoutMs, maxToolCalls },
					extra.signal,
					call
				)
			);
		}
	);

	return server;
}
