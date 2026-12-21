import { describe, expect, it } from 'vitest';
import { nestedCallsSummary, readNestedToolCalls, type NestedToolCall } from './code-exec-tool.js';
import { isToolPending, isToolRunning } from './tool-meta.js';

const call = (over: Partial<NestedToolCall>): NestedToolCall => ({
	id: 'p:1',
	tool: 'get_states',
	server: 'ha',
	status: 'done',
	startedAt: 0,
	...over
});

describe('readNestedToolCalls', () => {
	it('reads well-formed entries only', () => {
		expect(readNestedToolCalls(undefined)).toEqual([]);
		expect(readNestedToolCalls({ content: [] })).toEqual([]);
		expect(readNestedToolCalls({ toolCalls: 'x' })).toEqual([]);
		expect(readNestedToolCalls({ toolCalls: [call({}), { id: 1 }, null] })).toEqual([call({})]);
	});
});

describe('nestedCallsSummary', () => {
	it('names the running call while the script runs', () => {
		expect(nestedCallsSummary([], true)).toBeNull();
		expect(
			nestedCallsSummary(
				[call({}), call({ id: 'p:2', tool: 'call_service', status: 'running' })],
				true
			)
		).toBe('Calling call_service… · 2 tool calls');
	});

	it('counts failures and stops once done', () => {
		expect(nestedCallsSummary([call({})], false)).toBe('1 tool call');
		expect(
			nestedCallsSummary(
				[
					call({}),
					call({ status: 'failed' }),
					call({ status: 'running' }),
					call({ status: 'stopped' })
				],
				false
			)
		).toBe('4 tool calls · 1 failed · 2 stopped');
	});
});

describe('isToolRunning', () => {
	it('treats a preliminary result as still running, but only while the reply streams', () => {
		const preliminary = { state: 'output-available', preliminary: true };
		expect(isToolRunning(preliminary, true)).toBe(true);
		expect(isToolRunning(preliminary, false)).toBe(false);
		expect(isToolPending(preliminary)).toBe(true);
		expect(isToolRunning({ state: 'output-available' }, true)).toBe(false);
		expect(isToolRunning({ state: 'input-available' }, true)).toBe(true);
	});
});
