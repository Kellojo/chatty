import { describe, expect, it } from 'vitest';
import {
	advanceFocus,
	currentSubagents,
	FAILURE_HOLD_MS,
	NO_FOCUS,
	QUIET_AFTER_MS,
	shortenUrls,
	statusSummary,
	subagentStatus,
	subagentView,
	type SubagentStatus
} from './subagent-overview.js';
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

describe('currentSubagents', () => {
	it("lists the current turn's calls, finished ones included", () => {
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
				native('new', 'input-available'),
				native('ready', 'output-available', report({ status: 'completed' }))
			])
		];
		const calls = currentSubagents(messages, 'a2');
		expect(calls.map((c) => c.toolCallId)).toEqual(['new', 'ready']);
		expect(calls[0]).toMatchObject({ native: true, active: true, messageId: 'a2' });
		// The next message starts a new turn, without them.
		expect(currentSubagents([...messages, msg('u3', 'user', [])], null)).toEqual([]);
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
		expect(currentSubagents(messages, null).map((c) => c.toolCallId)).toEqual(['c1']);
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
			progress: {
				steps: 5,
				current: 'Fetched: example.com',
				recent: ['Searched: a', 'Fetched: example.com'],
				activeAt: 2000
			}
		} as SubagentInfo;
		expect(subagentView(running, live)).toMatchObject({
			phase: 'running',
			starting: false,
			activity: 'Step 5 · Fetched: example.com',
			steps: [
				{ n: 4, text: 'Searched: a' },
				{ n: 5, text: 'Fetched: example.com' }
			],
			activeAt: 2000,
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
			steps: [{ n: null, text: 'Reading hooks.server.ts' }],
			startedAt: 10
		});
	});

	it('calls a coding agent cancelled in T3 stopped, not failed', () => {
		const part = { ...codingAgent('c', 'output-error'), errorText: 'Cancelled' };
		expect(subagentView(call(part), null).phase).toBe('stopped');
	});
});

describe('subagentStatus', () => {
	const view = (over: Record<string, unknown>) =>
		({ phase: 'running', starting: false, activeAt: 0, ...over }) as never;

	it('turns quiet once nothing came for a while', () => {
		expect(subagentStatus(view({}), true, QUIET_AFTER_MS - 1)).toBe('working');
		expect(subagentStatus(view({}), true, QUIET_AFTER_MS)).toBe('quiet');
		// Coding agents report less often.
		expect(subagentStatus(view({}), false, QUIET_AFTER_MS)).toBe('working');
		expect(subagentStatus(view({ activeAt: null }), true, 1e9)).toBe('working');
		expect(subagentStatus(view({ starting: true }), true, 1e9)).toBe('starting');
		expect(subagentStatus(view({ phase: 'done' }), true, 1e9)).toBe('done');
	});
});

describe('statusSummary', () => {
	it('puts what needs a look first', () => {
		expect(statusSummary(['done', 'working', 'failed', 'starting', 'quiet'])).toBe(
			'1 failed, 1 quiet, 2 working, 1 done'
		);
	});
});

describe('advanceFocus', () => {
	const items = (...list: [string, SubagentStatus][]) =>
		list.map(([id, status]) => ({ id, status }));

	it('stays on one until it ends, then goes to the next at work', () => {
		const first = advanceFocus(NO_FOCUS, items(['a', 'working'], ['b', 'working']), 0);
		expect(first.id).toBe('a');
		expect(advanceFocus(first, items(['a', 'working'], ['b', 'working']), 1)).toBe(first);
		expect(advanceFocus(first, items(['a', 'done'], ['b', 'working']), 2).id).toBe('b');
	});

	it('shows a failure for a while, once', () => {
		const list = items(['a', 'working'], ['b', 'failed']);
		const failed = advanceFocus(NO_FOCUS, list, 0);
		expect(failed.id).toBe('b');
		expect(advanceFocus(failed, list, FAILURE_HOLD_MS - 1).id).toBe('b');
		const after = advanceFocus(failed, list, FAILURE_HOLD_MS);
		expect(after.id).toBe('a');
		expect(advanceFocus(after, list, FAILURE_HOLD_MS + 1)).toBe(after);
	});

	it('raises each quiet spell again', () => {
		const quiet = items(['a', 'working'], ['b', 'quiet']);
		let focus = advanceFocus(NO_FOCUS, items(['a', 'working'], ['b', 'working']), 0);
		focus = advanceFocus(focus, quiet, 1);
		expect(focus.id).toBe('b');
		focus = advanceFocus(focus, items(['a', 'working'], ['b', 'done']), 2);
		expect(focus.id).toBe('a');
		focus = advanceFocus(focus, items(['a', 'quiet'], ['b', 'done']), 3);
		focus = advanceFocus(focus, items(['a', 'working'], ['b', 'done']), 4);
		expect(focus.seen.size).toBe(0);
	});

	it('keeps the last one shown when all are finished', () => {
		const focus = advanceFocus(NO_FOCUS, items(['a', 'working']), 0);
		expect(advanceFocus(focus, items(['a', 'done']), 1).id).toBe('a');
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
