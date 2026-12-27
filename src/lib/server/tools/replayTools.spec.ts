import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import {
	convertToModelMessages,
	dynamicTool,
	jsonSchema,
	readUIMessageStream,
	stepCountIs,
	streamText,
	type ModelMessage,
	type Tool,
	type UIMessage
} from 'ai';
import { MockLanguageModelV4, simulateReadableStream } from 'ai/test';
import { describe, expect, it } from 'vitest';
import { mcpResultToModelOutput, replayHistoryTools } from './replayTools.js';

const RESULT = {
	content: [{ type: 'text', text: 'hi' }],
	structuredContent: { x: 1 },
	isError: false
};
const MCP_META = { clientName: 'ai-sdk-mcp-client', toolName: 'list_items' };

function history(parts: UIMessage['parts']): UIMessage[] {
	return [
		{ id: 'u1', role: 'user', parts: [{ type: 'text', text: 'go' }] },
		{ id: 'a1', role: 'assistant', parts }
	];
}

function mcpPart(overrides: Record<string, unknown> = {}) {
	return {
		type: 'dynamic-tool',
		toolName: 'list_items',
		toolCallId: 'c1',
		state: 'output-available',
		input: {},
		output: RESULT,
		toolMetadata: MCP_META,
		...overrides
	} as unknown as UIMessage['parts'][number];
}

async function toolOutput(h: UIMessage[], tools: Record<string, Tool>) {
	const messages = await convertToModelMessages(h, {
		ignoreIncompleteToolCalls: true,
		tools: replayHistoryTools(h, tools)
	});
	const tool = messages.find((m) => m.role === 'tool');
	const part = tool?.content.find((p) => p.type === 'tool-result');
	return part?.type === 'tool-result' ? part.output : undefined;
}

describe('mcpResultToModelOutput', () => {
	it('maps outputs like @ai-sdk/mcp does', () => {
		expect(mcpResultToModelOutput({ output: 'plain' })).toEqual({ type: 'text', value: 'plain' });
		expect(mcpResultToModelOutput({ output: { a: 1 } })).toEqual({ type: 'json', value: { a: 1 } });
		expect(mcpResultToModelOutput({ output: null })).toEqual({ type: 'json', value: null });
		expect(
			mcpResultToModelOutput({
				output: {
					content: [
						{ type: 'text', text: 'hi' },
						{ type: 'image', data: 'AAAA', mimeType: 'image/png' },
						{ type: 'resource', resource: { uri: 'x://y' } }
					],
					structuredContent: { x: 1 }
				}
			})
		).toEqual({
			type: 'content',
			value: [
				{ type: 'text', text: 'hi' },
				{ type: 'file', mediaType: 'image/png', data: { type: 'data', data: 'AAAA' } },
				{ type: 'text', text: '{"type":"resource","resource":{"uri":"x://y"}}' }
			]
		});
	});

	it('marks failed MCP results as errors', () => {
		const text = [
			{ type: 'text', text: 'a' },
			{ type: 'text', text: 'b' }
		];
		const convert = (output: unknown) => mcpResultToModelOutput({ output });
		expect(convert({ isError: true, content: text })).toEqual({
			type: 'error-text',
			value: 'a\nb'
		});
		const image = [{ type: 'image', data: 'AAAA', mimeType: 'image/png' }];
		expect(convert({ isError: true, content: image })).toEqual({
			type: 'error-json',
			value: image
		});
		expect(convert({ isError: true, content: [], structuredContent: { x: 1 } })).toEqual({
			type: 'error-json',
			value: { x: 1 }
		});
		expect(convert({ isError: true, toolResult: 'no' })).toEqual({
			type: 'error-json',
			value: 'no'
		});
		// Not an MCP envelope: a tool's own output that happens to have isError.
		expect(convert({ isError: true, a: 1 })).toEqual({
			type: 'json',
			value: { isError: true, a: 1 }
		});
	});

	it('is checked against the installed @ai-sdk/mcp version', async () => {
		// On failure: compare mcpResultToModelOutput with mcpToModelOutput in the
		// new @ai-sdk/mcp dist, update the copy, then update this version.
		const require = createRequire(import.meta.url);
		const pkgPath = require.resolve('@ai-sdk/mcp/package.json');
		const { version } = JSON.parse(await readFile(pkgPath, 'utf8')) as { version: string };
		expect(version).toBe('2.0.122');
	});
});

describe('replayHistoryTools', () => {
	it('replays a missing MCP tool result as its content parts', async () => {
		expect(await toolOutput(history([mcpPart()]), {})).toEqual({
			type: 'content',
			value: [{ type: 'text', text: 'hi' }]
		});
	});

	it('covers static tool parts too', async () => {
		const part = mcpPart({ type: 'tool-list_items', toolName: undefined });
		expect(await toolOutput(history([part]), {})).toEqual({
			type: 'content',
			value: [{ type: 'text', text: 'hi' }]
		});
	});

	it('treats legacy parts without metadata as MCP only when shaped like a CallToolResult', async () => {
		expect(await toolOutput(history([mcpPart({ toolMetadata: undefined })]), {})).toEqual({
			type: 'content',
			value: [{ type: 'text', text: 'hi' }]
		});
		const plain = mcpPart({ toolMetadata: undefined, output: { loaded: [] } });
		expect(replayHistoryTools(history([plain]), {})).toEqual({});
	});

	it('adds no stand-in for non-MCP tools, present tools or unfinished calls', () => {
		const present: Record<string, Tool> = { list_items: { description: 'real' } as Tool };
		expect(replayHistoryTools(history([mcpPart()]), present)).toBe(present);
		const nonMcp = mcpPart({ toolMetadata: { source: 'builtin' } });
		const pending = mcpPart({ state: 'input-available', output: undefined });
		const failed = mcpPart({ state: 'output-error', output: undefined, errorText: 'boom' });
		expect(replayHistoryTools(history([nonMcp, pending, failed]), {})).toEqual({});
	});

	it('uses own keys only, so a tool named like an Object method still gets a stand-in', () => {
		const tools = replayHistoryTools(history([mcpPart({ toolName: 'constructor' })]), {});
		expect(Object.hasOwn(tools, 'constructor')).toBe(true);
	});

	it('drops unfinished calls and replays errors without the tool', async () => {
		const pending = mcpPart({ toolCallId: 'c2', state: 'input-available', output: undefined });
		const failed = mcpPart({
			toolCallId: 'c3',
			state: 'output-error',
			output: undefined,
			errorText: 'boom'
		});
		const messages = await convertToModelMessages(history([pending, failed]), {
			ignoreIncompleteToolCalls: true,
			tools: replayHistoryTools(history([pending, failed]), {})
		});
		const ids = messages.flatMap((m) =>
			Array.isArray(m.content)
				? m.content.map((p) => ('toolCallId' in p ? p.toolCallId : null))
				: []
		);
		expect(ids).not.toContain('c2');
		const tool = messages.find((m) => m.role === 'tool');
		const result = tool?.content.find((p) => p.type === 'tool-result');
		expect(result?.type === 'tool-result' && result.output).toEqual({
			type: 'error-text',
			value: 'boom'
		});
	});
});

describe('replay matches the prompt the model saw', () => {
	const usage = {
		inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
		outputTokens: { total: 1, text: 1, reasoning: undefined }
	};

	async function run() {
		const prompts: ModelMessage[][] = [];
		const model = new MockLanguageModelV4({
			doStream: async (opts) => {
				prompts.push(opts.prompt as ModelMessage[]);
				const chunks: unknown[] =
					prompts.length === 1
						? [
								{ type: 'stream-start' as const, warnings: [] },
								{
									type: 'tool-call' as const,
									toolCallId: 'call-1',
									toolName: 'list_items',
									input: '{}'
								},
								{
									type: 'finish' as const,
									finishReason: { unified: 'tool-calls' as const, raw: 'tool_calls' },
									usage
								}
							]
						: [
								{ type: 'stream-start' as const, warnings: [] },
								{ type: 'text-start' as const, id: 't' },
								{ type: 'text-delta' as const, id: 't', delta: 'done' },
								{ type: 'text-end' as const, id: 't' },
								{
									type: 'finish' as const,
									finishReason: { unified: 'stop' as const, raw: 'stop' },
									usage
								}
							];
				return { stream: simulateReadableStream({ chunks: chunks as never[] }) };
			}
		});
		const listItems = dynamicTool({
			description: 'List items',
			inputSchema: jsonSchema({ type: 'object', properties: {} }),
			metadata: MCP_META,
			execute: async () => RESULT,
			toModelOutput: mcpResultToModelOutput
		});
		const user: UIMessage = { id: 'u1', role: 'user', parts: [{ type: 'text', text: 'go' }] };
		const result = streamText({
			model,
			messages: await convertToModelMessages([user]),
			tools: { list_items: listItems },
			stopWhen: stepCountIs(2)
		});
		let assistant: UIMessage | undefined;
		for await (const message of readUIMessageStream({ stream: result.toUIMessageStream() })) {
			assistant = message;
		}
		if (!assistant) throw new Error('no assistant message');
		return { prompts, listItems, h: [user, assistant] };
	}

	it('replays the tool call and result byte for byte, with or without the tool', async () => {
		const { prompts, listItems, h } = await run();
		expect(prompts).toHaveLength(2);
		const seen = prompts[1].slice(1);
		for (const tools of [{}, { list_items: listItems }] as Record<string, Tool>[]) {
			const replayed = await convertToModelMessages(h, {
				ignoreIncompleteToolCalls: true,
				tools: replayHistoryTools(h, tools)
			});
			// The second call saw: user, assistant tool call, tool result. Provider
			// options are compared too, so leaked metadata would also fail here.
			expect(replayed.slice(1, 3)).toEqual(seen);
		}
	});
});
