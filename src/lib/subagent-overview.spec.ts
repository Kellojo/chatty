import { describe, expect, it } from 'vitest';
import { workingSubagents, shortenUrls, subagentView } from './subagent-overview.js';
import type { SubagentInfo } from './subagent-tool.js';

const native = (id: string, state: string, output?: unknown) => ({
	type: 'dynamic-tool',
	toolName: 'run_subagent',
	toolCallId: id,
	state,
	input: { description: `Task ${id}`, prompt: 'Do it' },
	output
});
const codingAgent = (id: string, state: string, input: Record<string, unknown> = {}) => ({
	type: 'dynamic-tool',
	toolName: 'Agent',
	toolCallId: id,
	state,
	input: { description: `Coding ${id}`, prompt: 'Look', ...input }
});
const report = (body: Record<string, unknown>) => ({
	content: [{ type: 'text', text: JSON.stringify({ conversationId: 'sub-1', ...body }) }]
});
const msg = (id: string, role: string, parts: unknown[]) => ({ id, role, parts }) as never;

describe('workingSubagents', () => {
	it('lists the native calls of the reply being generated', () => {
		const messages = [
			msg('u1', 'user', [{ type: 'text', text: 'first' }]),
			msg('a1', 'assistant', [
				native('old', 'output-available', report({ status: 'completed' })),
				native('cut', 'input-available')
			]),
			msg('u2', 'user', [{ type: 'text', text: 'second' }]),
			msg('a2', 'assistant', [
				{ type: 'text', text: 'On it' },
				{ type: 'dynamic-tool', toolName: 'fetch', toolCallId: 'f', state: 'input-available' },
				native('new', 'input-available')
			])
		];
		const calls = workingSubagents(messages, 'a2');
		expect(calls.map((c) => c.toolCallId)).toEqual(['new']);
		expect(calls[0]).toMatchObject({ native: true, active: true, messageId: 'a2' });
		expect(workingSubagents(messages, null)).toEqual([]);
	});

	it('keeps a coding agent T3 reports running, past a queued follow-up', () => {
		const messages = [
			msg('u1', 'user', []),
			msg('a1', 'assistant', [
				codingAgent('c1', 'input-available', { running: true }),
				codingAgent('c2', 'input-available')
			]),
			msg('u2', 'user', []),
			msg('a2', 'assistant', [{ type: 'text', text: 'Meanwhile…' }])
		];
		expect(workingSubagents(messages, null).map((c) => c.toolCallId)).toEqual(['c1']);
	});
});

describe('subagentView', () => {
	const call = (part: { type: string; toolName: string }, active = false) => ({
		toolCallId: 'x',
		messageId: 'm',
		native: part.toolName === 'run_subagent',
		part,
		active
	});

	it('shows a native subagent handing off, then its live step', () => {
		const running = call(native('n', 'input-available'), true);
		expect(subagentView(running, null)).toMatchObject({ phase: 'running', starting: true });
		const live = {
			id: 'sub-9',
			status: 'running',
			startedAt: 1000,
			progress: { steps: 2, current: 'Fetched: example.com' }
		} as SubagentInfo;
		expect(subagentView(running, live)).toMatchObject({
			phase: 'running',
			starting: false,
			activity: 'Step 2 · Fetched: example.com',
			startedAt: 1000
		});
	});

	it("reads a native subagent's report and failures", () => {
		const finished = call(
			native(
				'n',
				'output-available',
				report({ status: 'completed', result: '**Use pgvector.**', startedAt: 1, endedAt: 5 })
			)
		);
		expect(subagentView(finished, null)).toMatchObject({
			phase: 'done',
			activity: 'Use pgvector.',
			startedAt: 1,
			endedAt: 5
		});
		const failed = call(
			native('n', 'output-available', report({ status: 'failed', error: 'Model offline\nmore' }))
		);
		expect(subagentView(failed, null)).toMatchObject({
			phase: 'failed',
			activity: 'Model offline'
		});
	});

	it('marks a cut-off native call stopped unless its subagent still works', () => {
		const cut = call(native('n', 'input-available'));
		expect(subagentView(cut, null).phase).toBe('stopped');
		expect(subagentView(cut, { status: 'running', progress: null } as SubagentInfo).phase).toBe(
			'running'
		);
	});

	it("follows a coding agent's own running flag and progress", () => {
		const view = subagentView(
			call(
				codingAgent('c', 'input-available', {
					running: true,
					progress: 'Reading hooks.server.ts',
					provider: 'claudeAgent',
					startedAt: 10
				})
			),
			null
		);
		expect(view).toMatchObject({
			phase: 'running',
			title: 'Coding c',
			activity: 'Reading hooks.server.ts',
			startedAt: 10
		});
	});
});

describe('shortenUrls', () => {
	it('keeps host and path, drops scheme, www and query', () => {
		expect(shortenUrls('Fetched: https://www.geizhals.de/?cat=fans&x=1')).toBe(
			'Fetched: geizhals.de'
		);
		expect(shortenUrls('Fetched: http://qdrant.tech/docs/filtering/#x')).toBe(
			'Fetched: qdrant.tech/docs/filtering'
		);
		expect(shortenUrls('Searching the web')).toBe('Searching the web');
	});
});
