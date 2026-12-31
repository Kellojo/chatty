import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { jsonSchema, readUIMessageStream, stepCountIs, streamText, tool, type Tool } from 'ai';
import { MockLanguageModelV4, simulateReadableStream } from 'ai/test';
import { createMCPClient, type MCPTransport } from '@ai-sdk/mcp';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { CODE_EXEC_TOOL, readNestedToolCalls, type NestedToolCall } from '$lib/code-exec-tool.js';
import { createCodeExecServer } from '../mcp/servers/code-exec.js';
import { forwardCancellation } from '../mcp/clientManager.js';
import { createBoardServer } from '../mcp/servers/board.js';
import { mcpResultToModelOutput } from './replayTools.js';
import { RunScope } from './runScope.js';
import {
	currentSandboxHost,
	currentToolCallId,
	runInToolCall,
	runWithSandboxHost
} from './call-context.js';
import {
	BOARD_READ_TOOLS,
	boundToolCalls,
	convertToolResult,
	createSandboxHostFactory,
	formatTrace,
	installSandboxHost,
	isBlocked
} from './sandboxHost.js';
import { wrapMcpTools } from './wrap.js';

let tmpDir: string;
const closers: Array<() => Promise<void>> = [];

beforeAll(async () => {
	tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'sandbox-host-test-'));
});

afterAll(async () => {
	for (const close of closers) await close().catch(() => undefined);
	await fsp.rm(tmpDir, { recursive: true, force: true });
});

type ExecResult = { content?: Array<{ type: string; text?: string }>; isError?: boolean } & {
	toolCalls?: NestedToolCall[];
};

/** MCP tools are dynamic tools: their UI parts are `dynamic-tool` with a toolName. */
function isCodeExecPart(p: { type?: unknown; toolName?: unknown }): boolean {
	return p.type === 'dynamic-tool' && p.toolName === CODE_EXEC_TOOL;
}

function textOf(result: unknown): string {
	return ((result as ExecResult).content ?? []).map((p) => p.text ?? '').join('\n');
}

function mcpText(value: unknown, extra: Record<string, unknown> = {}) {
	return {
		content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value) }],
		...extra
	};
}

/** A turn-like catalog: the real code_exec over MCP, wrapped as registry.ts does, plus fake tools. */
async function makeCatalog(
	extra: Record<string, { server: string; tool: Tool }> = {},
	ctx: { signal?: AbortSignal } = {}
) {
	const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
	const server = createCodeExecServer({
		userId: 'u',
		role: 'user',
		workspaceDir: tmpDir,
		documentsDir: path.join(tmpDir, 'docs'),
		...ctx
	});
	await server.connect(serverTransport);
	const client = await createMCPClient({
		transport: forwardCancellation(clientTransport) as unknown as MCPTransport,
		maxRetries: 0
	});
	closers.push(async () => {
		await client.close();
		await server.close();
	});
	const listed = (await client.tools()) as unknown as Record<string, Tool>;
	const tools: Record<string, Tool> = { ...wrapMcpTools(listed, 'code-exec') };
	const toolToServer: Record<string, string> = { [CODE_EXEC_TOOL]: 'code-exec' };
	for (const [name, { server: s, tool: t }] of Object.entries(extra)) {
		Object.assign(tools, wrapMcpTools({ [name]: t }, s));
		toolToServer[name] = s;
	}
	const catalog = { tools, toolToServer };
	installSandboxHost(catalog);
	return catalog;
}

/** Runs the installed code_exec like the AI SDK does: every yield, the last one is the output. */
async function runCode(
	catalog: { tools: Record<string, Tool> },
	input: Record<string, unknown>,
	options: { abortSignal?: AbortSignal } = {}
) {
	const yields: unknown[] = [];
	const result = catalog.tools[CODE_EXEC_TOOL].execute!(input, {
		toolCallId: 'parent',
		messages: [],
		...options
	} as never);
	for await (const value of result as AsyncIterable<unknown>) yields.push(value);
	return { final: yields.at(-1) as ExecResult, preliminary: yields.slice(0, -1) as ExecResult[] };
}

const states = [
	{ entity_id: 'sensor.kitchen', state: '25.5', attributes: { friendly_name: 'Kitchen' } },
	{ entity_id: 'sensor.bath', state: '21', attributes: { friendly_name: 'Bath' } },
	{ entity_id: 'light.desk', state: 'on', attributes: { friendly_name: 'Desk' } }
];

function fakeTool(execute: (input: unknown, options: unknown) => unknown, description = 'A tool.') {
	return tool({
		description,
		inputSchema: jsonSchema<Record<string, unknown>>({
			type: 'object',
			properties: { area: { type: 'string' } }
		}),
		execute: execute as never
	}) as Tool;
}

describe('code_exec with callTool (end to end)', () => {
	it('reaches the handler through the real path and returns parsed JSON', async () => {
		const getStates = vi.fn(async (...args: [unknown, unknown]) =>
			mcpText(args.length ? states : [])
		);
		const catalog = await makeCatalog({
			get_states: { server: 'homeassistant', tool: fakeTool(getStates, 'Get all states.') }
		});
		const { final, preliminary } = await runCode(catalog, {
			code: `const s = await callTool('get_states', {});
return s.filter((x) => x.entity_id.startsWith('sensor.') && +x.state > 24).map((x) => x.attributes.friendly_name);`
		});
		expect(final.isError).toBeFalsy();
		expect(textOf(final)).toContain('Result: ["Kitchen"]');
		expect(textOf(final)).toContain('Tool calls (1): homeassistant/get_states ×1');
		expect(getStates).toHaveBeenCalledTimes(1);
		expect(getStates.mock.calls[0][1]).toMatchObject({ toolCallId: 'parent:1' });
		// The chat's copy of the calls, with details on the final output only.
		expect(final.toolCalls).toHaveLength(1);
		expect(final.toolCalls![0]).toMatchObject({
			id: 'parent:1',
			tool: 'get_states',
			server: 'homeassistant',
			status: 'done',
			input: '{}'
		});
		expect(final.toolCalls![0].preview).toContain('sensor.kitchen');
		expect(preliminary.length).toBeGreaterThan(0);
		for (const p of preliminary) {
			expect(p.content).toEqual([]);
			for (const c of p.toolCalls ?? []) expect(c.input ?? c.preview ?? c.error).toBeUndefined();
		}
		// The description tells the model about it.
		expect(catalog.tools[CODE_EXEC_TOOL].description).toContain('callTool(name, args)');
	});

	it('starts every run with a fresh call counter and trace', async () => {
		const catalog = await makeCatalog({
			ping: { server: 's', tool: fakeTool(async () => mcpText('pong')) }
		});
		const first = await runCode(catalog, {
			code: `await callTool('ping'); await callTool('ping');`
		});
		const second = await runCode(catalog, { code: `return await callTool('ping');` });
		expect(textOf(first.final)).toContain('Tool calls (2)');
		expect(textOf(second.final)).toContain('Tool calls (1)');
		expect(textOf(second.final)).toContain('Result: pong');
		expect(second.final.toolCalls?.map((c) => c.id)).toEqual(['parent:1']);
	});

	it('runs a bare top-level await script as an async function', async () => {
		const catalog = await makeCatalog({
			ping: { server: 's', tool: fakeTool(async () => mcpText('pong')) }
		});
		const withReturn = await runCode(catalog, {
			code: `const r = await callTool('ping');\nreturn r + '!';`
		});
		expect(textOf(withReturn.final)).toContain('Result: pong!');
		const without = await runCode(catalog, {
			code: `const r = await callTool('ping');\nconsole.log(r);`
		});
		expect(textOf(without.final)).toContain('pong');
		expect(textOf(without.final)).toContain('use `return` for a result');
		const broken = await runCode(catalog, { code: `await callTool('ping'); this is @@ broken` });
		expect(broken.final.isError).toBe(true);
	});

	it('lets scripts catch tool errors and lists the failure', async () => {
		const catalog = await makeCatalog({
			flaky: {
				server: 's',
				tool: fakeTool(async () => mcpText('error: entity not found', { isError: true }))
			},
			boom: {
				server: 's',
				tool: fakeTool(async () => {
					throw new Error('kaput');
				})
			}
		});
		const { final } = await runCode(catalog, {
			code: `const out = [];
for (const t of ['flaky', 'boom']) { try { await callTool(t); } catch (e) { out.push(e.message); } }
return out;`
		});
		const text = textOf(final);
		expect(text).toContain('[s/flaky] entity not found');
		// One prefix only, though the wrapper already added one.
		expect(text).toContain('[s/boom] kaput');
		expect(text).not.toContain('[s/boom] [s/boom]');
		expect(text).toContain('failed: s/flaky ×1, s/boom ×1');
		expect(final.toolCalls?.map((c) => c.status)).toEqual(['failed', 'failed']);
		expect(final.toolCalls?.[0].error).toBe('entity not found');
	});

	it('shows the last result shape when the script throws after a call', async () => {
		const catalog = await makeCatalog({
			get_states: { server: 'ha', tool: fakeTool(async () => mcpText(states)) }
		});
		const { final } = await runCode(catalog, {
			code: `const s = await callTool('get_states'); return s.items.map((x) => x.id);`
		});
		expect(final.isError).toBe(true);
		expect(textOf(final)).toMatch(
			/Last tool result \(get_states: Array\(3\) of \{entity_id: string/
		);
		expect(final.toolCalls).toHaveLength(1);
	});

	it('refuses a blocked tool named by an array through the raw bridge', async () => {
		const execute = vi.fn(async () => mcpText('x'));
		const catalog = await makeCatalog({ ask_user: { server: 'chatty', tool: fakeTool(execute) } });
		const { final } = await runCode(catalog, {
			code: `await __callTool.apply(undefined, [['ask_user'], '{}'], {
	arguments: { copy: true },
	result: { promise: true, copy: true }
});`
		});
		expect(textOf(final)).toContain('callTool takes a tool name');
		expect(execute).not.toHaveBeenCalled();
	});

	it('refuses blocked tools and unknown ones, and lists only callable tools', async () => {
		const catalog = await makeCatalog({
			ask_user: { server: 'chatty', tool: fakeTool(async () => mcpText('x')) },
			canvas_add_items: { server: 'board', tool: fakeTool(async () => mcpText('x')) },
			canvas_get_board: { server: 'board', tool: fakeTool(async () => mcpText({ items: [] })) },
			get_states: {
				server: 'ha',
				tool: fakeTool(async () => mcpText(states), 'Get all states. More.')
			}
		});
		const { final } = await runCode(catalog, {
			code: `const errors = [];
for (const t of ['ask_user', 'canvas_add_items', 'code_exec', 'nope']) {
	try { await callTool(t); } catch (e) { errors.push(e.message); }
}
return { errors, tools: listTools().map((t) => t.name), states: listTools('state'), info: describeTool('get_states'), hidden: describeTool('ask_user') };`
		});
		const result = JSON.parse(textOf(final).match(/Result: (.*)/)![1]);
		expect(result.errors[0]).toContain("ask_user can't be called from code");
		expect(result.errors[1]).toContain("canvas_add_items can't be called from code");
		expect(result.errors[2]).toContain("code_exec can't be called from code");
		expect(result.errors[3]).toContain('Unknown tool "nope"');
		expect(result.tools.sort()).toEqual(['canvas_get_board', 'get_states']);
		expect(result.states).toEqual([
			{ name: 'get_states', server: 'ha', description: 'Get all states.' }
		]);
		expect(result.info.inputSchema).toMatchObject({ properties: { area: { type: 'string' } } });
		expect(result.hidden).toBeNull();
		// Refused calls never started, so nothing ran or was recorded.
		expect(final.toolCalls).toBeUndefined();
	});

	it('caps the number of calls per run', async () => {
		const catalog = await makeCatalog({
			ping: { server: 's', tool: fakeTool(async () => mcpText('pong')) }
		});
		const { final } = await runCode(catalog, {
			maxToolCalls: 3,
			code: `for (let i = 0; i < 5; i++) await callTool('ping');`
		});
		expect(final.isError).toBe(true);
		expect(textOf(final)).toContain('Tool call limit reached (3)');
		expect(textOf(final)).toContain('Tool calls (3): s/ping ×3');
	});

	it('runs at most 4 calls at once and settles all of them', async () => {
		let inFlight = 0;
		let peak = 0;
		const catalog = await makeCatalog({
			slow: {
				server: 's',
				tool: fakeTool(async (input) => {
					inFlight++;
					peak = Math.max(peak, inFlight);
					await new Promise((r) => setTimeout(r, 20));
					inFlight--;
					return mcpText({ n: (input as { n: number }).n });
				})
			}
		});
		const { final } = await runCode(catalog, {
			code: `const r = await Promise.all([1,2,3,4,5,6].map((n) => callTool('slow', { n }))); return r.map((x) => x.n);`
		});
		expect(textOf(final)).toContain('Result: [1,2,3,4,5,6]');
		expect(peak).toBe(4);
		expect(final.toolCalls).toHaveLength(6);
	});

	it('stops at the wall timeout while a tool hangs, and aborts that call', async () => {
		let signal: AbortSignal | undefined;
		const catalog = await makeCatalog({
			hang: {
				server: 's',
				tool: fakeTool((_input, options) => {
					signal = (options as { abortSignal?: AbortSignal }).abortSignal;
					return new Promise(() => {}); // never settles, ignores the signal
				})
			}
		});
		const { final } = await runCode(catalog, {
			wallTimeoutMs: 300,
			timeoutMs: 200,
			code: `await callTool('hang');`
		});
		expect(final.isError).toBe(true);
		expect(textOf(final)).toContain('Execution stopped: timed out after 0.3s');
		expect(signal?.aborted).toBe(true);
		expect(final.toolCalls?.[0].status).toBe('stopped');
	});

	it('ends a busy loop after an await at the wall timeout', async () => {
		const catalog = await makeCatalog({
			ping: { server: 's', tool: fakeTool(async () => mcpText('pong')) }
		});
		const started = Date.now();
		const { final } = await runCode(catalog, {
			wallTimeoutMs: 400,
			timeoutMs: 200,
			code: `await callTool('ping'); while (true) {}`
		});
		expect(textOf(final)).toContain('Execution stopped: timed out');
		expect(Date.now() - started).toBeLessThan(5000);
	});

	it('stops when the turn is cancelled', async () => {
		const turn = new AbortController();
		const catalog = await makeCatalog(
			{ hang: { server: 's', tool: fakeTool(() => new Promise(() => {})) } },
			{ signal: turn.signal }
		);
		setTimeout(() => turn.abort(), 100);
		const { final } = await runCode(catalog, { code: `await callTool('hang');` });
		expect(textOf(final)).toContain('Execution stopped: cancelled');
	});

	it('refuses results too large for the sandbox without handing them in', async () => {
		const catalog = await makeCatalog({
			huge: { server: 's', tool: fakeTool(async () => mcpText('x'.repeat(3 * 1024 * 1024))) }
		});
		const { final } = await runCode(catalog, {
			memoryMb: 8,
			code: `try { await callTool('huge'); } catch (e) { return e.message; }`
		});
		expect(textOf(final)).toContain('more than this sandbox takes (2.0MB)');
	});

	it('keeps the calls when code_exec itself throws', async () => {
		const throwing = {
			description: 'code',
			inputSchema: jsonSchema({ type: 'object' }),
			execute: async () => {
				throw new Error('[code-exec/code_exec] connection closed');
			}
		} as unknown as Tool;
		const catalog = { tools: { [CODE_EXEC_TOOL]: throwing }, toolToServer: {} };
		installSandboxHost(catalog);
		const { final } = await runCode(catalog, { code: '1' });
		expect(final.isError).toBe(true);
		expect(textOf(final)).toContain('connection closed');
	});

	it('is idempotent and leaves catalogs without code_exec alone', async () => {
		const catalog = await makeCatalog();
		const installed = catalog.tools[CODE_EXEC_TOOL];
		installSandboxHost(catalog);
		expect(catalog.tools[CODE_EXEC_TOOL]).toBe(installed);
		expect(String(installed.description).match(/callTool\(name, args\)/g)).toHaveLength(1);
		const empty = { tools: {}, toolToServer: {} };
		installSandboxHost(empty);
		expect(empty.tools).toEqual({});
	});

	it('defines no tool globals without a host (gateway, plain MCP calls)', async () => {
		expect(currentSandboxHost()).toBeUndefined();
		const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
		const server = createCodeExecServer({
			userId: 'u',
			role: 'user',
			workspaceDir: tmpDir,
			documentsDir: tmpDir
		});
		await server.connect(serverTransport);
		const client = await createMCPClient({ transport: clientTransport, maxRetries: 0 });
		try {
			const tools = (await client.tools()) as unknown as Record<string, Tool>;
			const result = await tools[CODE_EXEC_TOOL].execute!(
				{ code: '[typeof callTool, typeof listTools, typeof shape]' },
				{ toolCallId: 't', messages: [] } as never
			);
			expect(textOf(result)).toContain('Result: ["undefined","undefined","function"]');
		} finally {
			await client.close();
			await server.close();
		}
	});
});

describe('the model never sees the nested calls', () => {
	it('keeps toolCalls out of the model output, live and replayed', async () => {
		const catalog = await makeCatalog({
			ping: { server: 's', tool: fakeTool(async () => mcpText('pong')) }
		});
		const { final } = await runCode(catalog, { code: `return await callTool('ping');` });
		expect(final.toolCalls).toHaveLength(1);
		const live = await catalog.tools[CODE_EXEC_TOOL].toModelOutput!({
			toolCallId: 'parent',
			input: {},
			output: final
		} as never);
		expect(JSON.stringify(live)).not.toContain('toolCalls');
		expect(JSON.stringify(live)).toContain('Result: pong');
		const replayed = mcpResultToModelOutput({ output: final });
		expect(JSON.stringify(replayed)).not.toContain('toolCalls');
	});

	it('streams preliminary results to the UI and saves only the final one (AI SDK path)', async () => {
		const catalog = await makeCatalog({
			ping: { server: 's', tool: fakeTool(async () => mcpText('pong')) }
		});
		const prompts: unknown[] = [];
		const finish = {
			type: 'finish' as const,
			finishReason: { unified: 'tool-calls' as const, raw: 'tool_calls' },
			usage: {
				inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
				outputTokens: { total: 1, text: 1, reasoning: undefined }
			}
		};
		const model = new MockLanguageModelV4({
			doStream: async (opts) => {
				prompts.push(opts.prompt);
				const chunks: Array<Record<string, unknown>> =
					prompts.length === 1
						? [
								{ type: 'stream-start' as const, warnings: [] },
								{
									type: 'tool-call' as const,
									toolCallId: 'tc1',
									toolName: CODE_EXEC_TOOL,
									input: JSON.stringify({ code: `return await callTool('ping');` })
								},
								finish
							]
						: [
								{ type: 'stream-start' as const, warnings: [] },
								{ type: 'text-start' as const, id: 't' },
								{ type: 'text-delta' as const, id: 't', delta: 'done' },
								{ type: 'text-end' as const, id: 't' },
								{ ...finish, finishReason: { unified: 'stop' as const, raw: 'stop' } }
							];
				return { stream: simulateReadableStream({ chunks: chunks as never[] }) };
			}
		});
		const result = streamText({
			model,
			prompt: 'go',
			tools: catalog.tools,
			stopWhen: stepCountIs(3)
		});
		const sawPreliminary: boolean[] = [];
		let last: { parts: Array<Record<string, unknown>> } | undefined;
		const chunks: unknown[] = [];
		const ui = result.toUIMessageStream().pipeThrough(
			new TransformStream({
				transform(chunk, controller) {
					chunks.push(chunk);
					controller.enqueue(chunk);
				}
			})
		);
		for await (const message of readUIMessageStream({ stream: ui })) {
			last = message as never;
			const part = message.parts.find(isCodeExecPart) as
				{ preliminary?: boolean; state: string } | undefined;
			if (part?.state === 'output-available') sawPreliminary.push(part.preliminary === true);
		}
		expect(
			chunks.filter((c) => (c as { type: string; preliminary?: boolean }).preliminary === true)
				.length
		).toBeGreaterThan(0);
		expect(sawPreliminary).toContain(true);
		const part = last!.parts.find(isCodeExecPart)!;
		expect(part.preliminary).toBeUndefined();
		expect(readNestedToolCalls(part.output)).toHaveLength(1);
		expect(textOf(part.output)).toContain('Result: pong');
		// The second model step got only the content.
		const second = JSON.stringify(prompts[1]);
		expect(second).toContain('Result: pong');
		expect(second).not.toContain('toolCalls');
	});
});

describe('result conversion', () => {
	const cap = 1024 * 1024;
	it('prefers structuredContent, parses JSON objects/arrays and keeps other text', () => {
		expect(convertToolResult({ content: [], structuredContent: { a: 1 } }, 'l', cap)).toBe(
			'{"a":1}'
		);
		expect(convertToolResult(mcpText({ a: 1 }), 'l', cap)).toBe('{"a":1}');
		expect(convertToolResult(mcpText('123'), 'l', cap)).toBe('"123"');
		expect(convertToolResult(mcpText('true'), 'l', cap)).toBe('"true"');
		expect(convertToolResult(mcpText('{broken'), 'l', cap)).toBe('"{broken"');
		expect(
			convertToolResult(
				{
					content: [
						{ type: 'text', text: 'see' },
						{ type: 'image', data: 'AAAA', mimeType: 'image/png' }
					]
				},
				'l',
				cap
			)
		).toBe('["see",{"type":"image","mimeType":"image/png"}]');
	});

	it('passes non-MCP results through and refuses what is not JSON', () => {
		expect(convertToolResult({ ok: true }, 'l', cap)).toBe('{"ok":true}');
		const circular: Record<string, unknown> = {};
		circular.self = circular;
		expect(() => convertToolResult(circular, 's/t', cap)).toThrow(
			"s/t returned a value that isn't JSON"
		);
		expect(() => convertToolResult({ n: BigInt(1) }, 's/t', cap)).toThrow("isn't JSON");
	});

	it('refuses oversize text before serializing it', () => {
		const spy = vi.spyOn(JSON, 'stringify');
		try {
			expect(() => convertToolResult(mcpText('x'.repeat(2000)), 's/t', 1000)).toThrow(
				'more than this sandbox takes'
			);
			expect(spy).not.toHaveBeenCalled();
		} finally {
			spy.mockRestore();
		}
	});
});

describe('blocklist', () => {
	it('classifies every canvas tool', async () => {
		const server = createBoardServer({
			userId: 'u',
			role: 'user',
			workspaceDir: null,
			documentsDir: '',
			conversationId: 'c'
		});
		const names = Object.keys(
			(server as unknown as { _registeredTools: Record<string, unknown> })._registeredTools
		);
		expect(names.length).toBeGreaterThan(0);
		// A new canvas tool is blocked from scripts until it is listed as read-only here.
		for (const name of names) {
			expect(isBlocked(name, 'board')).toBe(!BOARD_READ_TOOLS.has(name));
		}
	});
});

describe('trace and budget', () => {
	const call = (over: Partial<NestedToolCall>): NestedToolCall => ({
		id: 'p:1',
		tool: 't',
		server: 's',
		status: 'done',
		startedAt: 0,
		...over
	});

	it('names failures with their reasons', () => {
		expect(formatTrace([])).toBe('');
		expect(
			formatTrace([
				call({}),
				call({ status: 'failed', error: 'nope' }),
				call({ tool: 'u', status: 'stopped' })
			])
		).toBe('Tool calls (3): s/t ×2, s/u ×1 – failed: s/t ×1, s/u ×1 (nope; stopped)');
	});

	it('drops details from the latest entries past 20KB', () => {
		const calls = Array.from({ length: 50 }, (_, i) =>
			call({ id: `p:${i}`, input: 'i'.repeat(500), preview: 'p'.repeat(200) })
		);
		const bounded = boundToolCalls(calls);
		expect(JSON.stringify(bounded).length).toBeLessThanOrEqual(20 * 1024);
		expect(bounded[0].input).toBeDefined();
		expect(bounded[49].input).toBeUndefined();
		expect(bounded).toHaveLength(50);
	});
});

describe('call context', () => {
	it('keeps the sandbox host through the tool wrapper, with the inner call id', () => {
		const factory = createSandboxHostFactory({ tools: {}, toolToServer: {} });
		const seen = runWithSandboxHost(factory, () =>
			runInToolCall('inner', () => [currentSandboxHost(), currentToolCallId()])
		);
		expect(seen).toEqual([factory, 'inner']);
		expect(runInToolCall(undefined, () => currentToolCallId())).toBeUndefined();
		expect(currentSandboxHost()).toBeUndefined();
	});
});

describe('RunScope', () => {
	it('merges present signals, skips missing ones and cleans up', async () => {
		const a = new AbortController();
		const spy = vi.spyOn(a.signal, 'removeEventListener');
		const scope = new RunScope([
			{ signal: a.signal, reason: 'cancelled' },
			{ signal: undefined, reason: 'x' }
		]);
		expect(scope.aborted).toBe(false);
		scope.dispose();
		scope.dispose();
		expect(spy).toHaveBeenCalledTimes(1);
		const b = new AbortController();
		const s2 = new RunScope([{ signal: b.signal, reason: 'cancelled' }]);
		const pending = s2.race(new Promise(() => {}));
		b.abort();
		await expect(pending).rejects.toThrow('Execution stopped: cancelled');
		await expect(s2.race(Promise.resolve(1))).rejects.toThrow('cancelled');
		s2.dispose();
	});

	it('starts aborted when a source already is, and times out', async () => {
		const a = new AbortController();
		a.abort();
		expect(new RunScope([{ signal: a.signal, reason: 'cancelled' }]).reason).toBe('cancelled');
		const timed = new RunScope([], 20);
		await expect(timed.race(new Promise(() => {}))).rejects.toThrow('timed out after 0.02s');
		timed.dispose();
	});

	it('leaves no listeners on a long-lived signal across runs', () => {
		const turn = new AbortController();
		const add = vi.spyOn(turn.signal, 'addEventListener');
		const remove = vi.spyOn(turn.signal, 'removeEventListener');
		for (let i = 0; i < 20; i++) {
			const scope = new RunScope([{ signal: turn.signal, reason: 'cancelled' }], 1000);
			scope.dispose();
		}
		expect(add).toHaveBeenCalledTimes(20);
		expect(remove).toHaveBeenCalledTimes(20);
	});
});

describe('createSandboxHostFactory', () => {
	it('emits a change per call start and finish', async () => {
		const changes: NestedToolCall[][] = [];
		const factory = createSandboxHostFactory(
			{
				tools: { ping: fakeTool(async () => mcpText('pong')) },
				toolToServer: { ping: 's' }
			},
			{ onChange: (c) => changes.push(c) }
		);
		const scope = new RunScope([]);
		const host = factory({ scope, maxCalls: 5, memoryMb: 128, parentToolCallId: 'x' });
		expect(await host.call('ping', {})).toBe('"pong"');
		expect(changes.map((c) => c[0].status)).toEqual(['running', 'done']);
		scope.dispose();
	});
});
