import { describe, expect, it } from 'vitest';
import {
	PENDING_TOOL_RESULT,
	findToolResult,
	isPendingToolResult,
	missingToolResultText,
	resolveToolReference,
	toolOutputData,
	toolResults
} from './tool-results.js';

/** A builtin MCP tool call, shaped like the AI SDK stores it. */
function mcp(toolName: string, texts: string[], opts: { isError?: boolean; state?: string } = {}) {
	return {
		type: 'dynamic-tool',
		toolName,
		toolCallId: `call-${Math.random()}`,
		state: opts.state ?? 'output-available',
		input: {},
		output: {
			content: texts.map((text) => ({ type: 'text', text })),
			isError: opts.isError ?? false
		}
	};
}

const lisbon = { location: { name: 'Lisbon' }, daily: [{ date: '2026-12-05', tmax: 17 }] };
const porto = { location: { name: 'Porto' }, daily: [{ date: '2026-12-05', tmax: 14 }] };

describe('toolOutputData', () => {
	it('reads the JSON an MCP result gave the model', () => {
		expect(toolOutputData({ content: [{ type: 'text', text: JSON.stringify(lisbon) }] })).toEqual(
			lisbon
		);
	});

	it('skips a plain-text part before the JSON (memory writes)', () => {
		const item = { action: 'created', path: 'people/ana.md', scope: 'personal' };
		const output = mcp('create_concept', ['created people/ana.md', JSON.stringify(item)]).output;
		expect(toolOutputData(output)).toEqual(item);
	});

	it('reads the JSON line before a note (search_chats)', () => {
		const chats = [{ id: 'c1', title: 'Trip', updatedAt: 1 }];
		const output = mcp('search_chats', [
			`${JSON.stringify(chats)}\nSome chats are private.`
		]).output;
		expect(toolOutputData(output)).toEqual(chats);
	});

	it('falls back to structuredContent, and takes a plain tool’s output as it is', () => {
		expect(
			toolOutputData({ content: [{ type: 'text', text: 'done' }], structuredContent: { a: 1 } })
		).toEqual({ a: 1 });
		expect(toolOutputData({ content: [{ type: 'text', text: 'done' }] })).toBeNull();
		expect(toolOutputData({ temp: 12 })).toEqual({ temp: 12 });
	});
});

describe('findToolResult', () => {
	const parts = [
		{ type: 'step-start' },
		mcp('get_weather', [JSON.stringify(lisbon)]),
		mcp('get_weather', ['error: location not found: Atlantis'], { isError: true }),
		{ type: 'tool-get_weather', state: 'output-error', errorText: 'boom', input: {} },
		mcp('get_weather', [JSON.stringify(porto)]),
		mcp('get_weather', [], { state: 'input-available' }),
		{ type: 'text', text: '```openui\nroot = Col([Weather(@Tool("get_weather"))])\n```' }
	];

	it('takes the latest successful result, ignoring failed and unfinished calls', () => {
		expect(toolResults(parts, 'get_weather')).toEqual([lisbon, porto]);
		expect(findToolResult({ parts }, 'get_weather')).toEqual(porto);
	});

	it('takes the nth successful result, 1-based', () => {
		expect(findToolResult({ parts }, 'get_weather', 1)).toEqual(lisbon);
		expect(findToolResult({ parts }, 'get_weather', 2)).toEqual(porto);
		expect(findToolResult({ parts }, 'get_weather', 3)).toBeUndefined();
		expect(findToolResult({ parts }, 'get_weather', 0)).toBeUndefined();
	});

	it('finds static tool parts too', () => {
		const output = { content: [{ type: 'text', text: '{"kind":"calculate","result":12}' }] };
		const part = { type: 'tool-calculate', state: 'output-available', input: {}, output };
		expect(findToolResult({ parts: [part] }, 'calculate')).toEqual({
			kind: 'calculate',
			result: 12
		});
	});

	it('finds nothing outside the reply', () => {
		expect(findToolResult({ parts: [] }, 'get_weather')).toBeUndefined();
		expect(findToolResult({ parts }, 'now')).toBeUndefined();
		expect(findToolResult(null, 'get_weather')).toBeUndefined();
	});
});

describe('resolveToolReference', () => {
	const scope = { parts: [mcp('get_weather', [JSON.stringify(lisbon)])] };

	it('resolves to the result', () => {
		expect(resolveToolReference({ scope, streaming: false }, { name: 'get_weather' })).toEqual(
			lisbon
		);
	});

	it('waits while the reply or the program is still being written', () => {
		const pending = resolveToolReference({ scope, streaming: true }, { name: 'now' });
		expect(pending).toBe(PENDING_TOOL_RESULT);
		expect(isPendingToolResult(pending)).toBe(true);
		expect(
			isPendingToolResult(resolveToolReference({ scope, streaming: false }, { name: 'now' }, true))
		).toBe(true);
		expect(isPendingToolResult(lisbon)).toBe(false);
	});

	it('throws in plain words once nothing more can arrive', () => {
		expect(() => resolveToolReference({ scope, streaming: false }, { name: 'now' })).toThrowError(
			'The “now” tool wasn’t called in this reply'
		);
		expect(() => resolveToolReference(undefined, { name: 'get_weather' })).toThrowError(
			'The “get_weather” tool wasn’t called in this reply'
		);
	});
});

describe('missingToolResultText', () => {
	it('names why the reference found nothing', () => {
		const failed = { parts: [mcp('now', ['error: bad zone'], { isError: true })] };
		const one = { parts: [mcp('get_weather', [JSON.stringify(lisbon)])] };
		expect(missingToolResultText({ parts: [] }, 'now')).toBe(
			'The “now” tool wasn’t called in this reply'
		);
		expect(missingToolResultText(failed, 'now')).toBe(
			'The “now” tool didn’t return a result in this reply'
		);
		expect(missingToolResultText(one, 'get_weather', 3)).toBe(
			'The “get_weather” tool returned only one result in this reply, not 3'
		);
		expect(missingToolResultText(one, 'get_weather', 0)).toBe(
			'The “get_weather” tool has no result number 0 in this reply'
		);
	});
});
