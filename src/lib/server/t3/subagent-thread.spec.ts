import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.resetModules();
process.env.DATABASE_PATH = ':memory:';
process.env.APP_SECRET = 'test-secret-test-secret';

type Payload = { threadId?: string; itemId?: string; fields?: string[] };
const call = vi.fn<(tag: string, payload: Payload) => Promise<unknown>>();
const { T3ClientError } = await import('./client.js');
vi.doMock('./client.js', () => ({
	connectT3: vi.fn(async () => ({ closed: false, call, onClose: () => () => {}, close: vi.fn() })),
	t3HttpGet: vi.fn(),
	T3ClientError
}));
vi.doMock('../events/bus.js', () => ({ publishServerEvent: vi.fn() }));

const { openDatabase } = await import('../db/index.js');
const conversations = await import('../db/repo/conversations.js');
const coding = await import('../db/repo/coding-conversations.js');
const { createCodingEnvironment } = await import('../db/repo/coding-environments.js');
const { readCodingSubagent, readCodingSubagentOutput } = await import('./subagent-thread.js');
const { closeAllT3Connections } = await import('./pool.js');

const AT = '2026-12-22T20:40:00.000Z';
const LATER = '2026-12-22T20:42:00.000Z';
let db: ReturnType<typeof openDatabase>;
let conversationId: string;
/** Turn items by thread, as `orchestration.getTurnItem` finds them. */
let items: Record<string, Record<string, unknown>[]>;
let messages: Record<string, unknown>[];

const subagent = (extra: Record<string, unknown> = {}) => ({
	id: 'call-1',
	type: 'subagent',
	status: 'completed',
	title: 'Find unused exports',
	prompt: 'Search src/lib for unused exports.',
	result: 'Found 4.',
	childThreadId: 'child',
	startedAt: AT,
	completedAt: LATER,
	...extra
});
const step = (id: string, ordinal: number, extra: Record<string, unknown>) => ({
	id,
	ordinal,
	// A subagent's own thread has no runs.
	runId: null,
	status: 'completed',
	startedAt: AT,
	completedAt: AT,
	...extra
});
const PROMPT = step('p', 1, {
	type: 'user_message',
	messageId: 'm-prompt',
	createdBy: 'agent',
	text: 'Search src/lib for unused exports.'
});
const COMMAND = step('c', 2, {
	type: 'command_execution',
	input: 'rg export',
	exitCode: 0,
	outputOmitted: true
});
const REPORT = step('r', 3, { type: 'assistant_message', text: 'Found 4.' });

beforeEach(() => {
	closeAllT3Connections();
	db = openDatabase(':memory:');
	for (const id of ['u1', 'u2']) {
		db.prepare(
			`INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt, role) VALUES (?, ?, ?, 0, 0, 0, 'user')`
		).run(id, id, `${id}@example.com`);
	}
	const env = createCodingEnvironment(db, 'u1', {
		name: 'T3',
		baseUrl: 'http://t3.test',
		token: 'token'
	});
	conversationId = conversations.createConversation(db, 'u1', {
		kind: 'chat',
		title: 'Clean up'
	}).id;
	coding.createCodingConversation(db, {
		conversationId,
		environmentId: env.id,
		projectId: 'p1',
		projectTitle: 'Project',
		providerInstanceId: 'claudeAgent',
		model: 'opus',
		runtimeMode: 'auto',
		workspaceMode: 'worktree',
		baseBranch: 'main'
	});
	coding.updateCodingConversation(db, conversationId, { threadId: 'task' });
	items = { task: [subagent()], child: [REPORT, COMMAND, PROMPT] };
	messages = [{ id: 'm-prompt', createdBy: 'agent', text: PROMPT.id }];
	call.mockReset();
	call.mockImplementation(async (tag, { threadId, itemId }) =>
		tag === 'orchestration.getTurnItem'
			? { item: items[threadId!]?.find((i) => i.id === itemId) ?? null }
			: { thread: { id: threadId }, turnItems: items[threadId!], messages }
	);
});

const read = () => readCodingSubagent(db, 'u1', conversationId, 'call-1');

describe('readCodingSubagent', () => {
	it('reads the subagent and its chat: the task, then its steps in order', async () => {
		const { subagent: info, messages } = await read();
		expect(info).toMatchObject({
			id: 'call-1',
			description: 'Find unused exports',
			parentId: conversationId,
			parentTitle: 'Clean up',
			status: 'completed',
			startedAt: Date.parse(AT),
			endedAt: Date.parse(LATER)
		});
		expect(messages.map((m) => [m.role, m.status])).toEqual([
			['user', 'complete'],
			['assistant', 'complete']
		]);
		expect(messages[0].parts).toEqual([
			{ type: 'text', text: 'Search src/lib for unused exports.' }
		]);
		expect(messages[1].parts).toMatchObject([
			{ toolName: 'run_command', toolCallId: 'c', output: { note: 'Output not loaded' } },
			{ type: 'text', text: 'Found 4.' }
		]);
	});

	it('keeps follow-ups apart and leaves out what the runtime told it', async () => {
		items.child.push(
			step('n', 4, { type: 'user_message', messageId: 'm-notice', text: 'Task done.' }),
			step('f', 5, { type: 'user_message', messageId: 'm-more', text: 'Now delete them.' }),
			step('d', 6, { type: 'assistant_message', text: 'Deleted.' })
		);
		messages.push({ id: 'm-notice', notification: { kind: 'background_task' } });
		const texts = (await read()).messages.map((m) => (m.parts.at(-1) as { text: string }).text);
		expect(texts).toEqual([
			'Search src/lib for unused exports.',
			'Found 4.',
			'Now delete them.',
			'Deleted.'
		]);
	});

	it('shows the task while the thread is still empty', async () => {
		items = { task: [subagent({ status: 'running', completedAt: null })], child: [] };
		const { subagent: info, messages } = await read();
		expect(info).toMatchObject({ status: 'running', endedAt: null });
		expect(messages).toMatchObject([{ role: 'user', parts: [{ text: subagent().prompt }] }]);
	});

	it('marks the last reply as still being written while it works', async () => {
		items.task = [subagent({ status: 'running', completedAt: null })];
		expect((await read()).messages.at(-1)).toMatchObject({ role: 'assistant', status: 'partial' });
	});

	it('says how it ended', async () => {
		items.task = [subagent({ status: 'failed', failure: { message: 'Out of tokens' } })];
		expect((await read()).subagent).toMatchObject({ status: 'failed', error: 'Out of tokens' });
		items.task = [subagent({ status: 'interrupted' })];
		expect((await read()).subagent).toMatchObject({ status: 'stopped', error: null });
	});

	it("only opens the task's own subagents, for its owner", async () => {
		await expect(readCodingSubagent(db, 'u2', conversationId, 'call-1')).rejects.toMatchObject({
			status: 404
		});
		expect(call).not.toHaveBeenCalled();
		items.task = [{ ...COMMAND, id: 'call-1', childThreadId: 'child' }];
		await expect(read()).rejects.toMatchObject({ status: 404 });
		items.task = [subagent({ childThreadId: null })];
		await expect(read()).rejects.toMatchObject({ status: 409 });
	});

	it('reports a T3 server that cannot be reached', async () => {
		call.mockRejectedValue(new T3ClientError('Server unreachable', 'unreachable'));
		await expect(read()).rejects.toMatchObject({ status: 502, message: 'Server unreachable' });
	});
});

describe('readCodingSubagentOutput', () => {
	const output = (step: string) =>
		readCodingSubagentOutput(db, 'u1', conversationId, 'call-1', step);

	it("fetches a step's output from the subagent's thread, cut to fit", async () => {
		items.child = [{ ...COMMAND, output: 'export const a' }];
		expect(await output('c')).toBe('export const a');
		items.child = [{ ...COMMAND, output: 'x'.repeat(50_000) }];
		expect((await output('c')).length).toBeLessThan(20_000);
	});

	it('refuses steps of other threads', async () => {
		await expect(output('call-1')).rejects.toMatchObject({ status: 404 });
	});
});
