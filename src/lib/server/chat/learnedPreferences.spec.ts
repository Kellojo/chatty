// The learned preferences note through a real chat turn: which turns get it in
// their system prompt. Only the model and the tool registry are mocked.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

process.env.DATABASE_PATH = ':memory:';
process.env.APP_SECRET = 'test-secret-test-secret';
process.env.MEMORY_VOLUME = fs.mkdtempSync(path.join(os.tmpdir(), 'learned-prefs-'));
process.env.WORKSPACES_VOLUME = fs.mkdtempSync(path.join(os.tmpdir(), 'learned-prefs-ws-'));

const model = vi.hoisted(() => ({ systems: [] as string[] }));

vi.mock('../llm/registry.js', async () => {
	const { MockLanguageModelV3 } = await import('ai/test');
	const { simulateReadableStream } = await import('ai');
	const usage = {
		inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
		outputTokens: { total: 1, text: 1, reasoning: undefined }
	};
	const mock = new MockLanguageModelV3({
		doStream: async (options) => {
			const system = options.prompt.find((m) => m.role === 'system');
			model.systems.push(system && typeof system.content === 'string' ? system.content : '');
			return {
				stream: simulateReadableStream({
					chunks: [
						{ type: 'text-start', id: 't1' },
						{ type: 'text-delta', id: 't1', delta: 'ok' },
						{ type: 'text-end', id: 't1' },
						{ type: 'finish', finishReason: 'stop', usage }
					] as never[]
				})
			};
		}
	});
	return {
		resolveModel: () => mock,
		roleModel: () => undefined,
		ModelUnavailableError: class ModelUnavailableError extends Error {}
	};
});

vi.mock('../tools/registry.js', () => ({
	buildTools: async () => ({
		tools: {},
		toolToServer: {},
		deferred: new Set(),
		externalServers: [],
		close: async () => undefined
	})
}));

const { getDb, closeDb } = await import('../db/index.js');
const { createConversation } = await import('../db/repo/conversations.js');
const { createProvider } = await import('../db/repo/providers.js');
const { createModel } = await import('../db/repo/models.js');
const { setUserSetting } = await import('../db/repo/user-settings.js');
const { writeConcept } = await import('../memory/bundle.js');
const { runChatTurn } = await import('./service.js');

type Db = ReturnType<typeof getDb>;
let db: Db;

beforeEach(async () => {
	closeDb();
	db = getDb();
	db.prepare(
		`INSERT INTO "user" (id, name, email, "emailVerified", "createdAt", "updatedAt", role)
		 VALUES ('u1', 'A', 'a@b.c', 0, 0, 0, 'user')`
	).run();
	createProvider(db, { name: 'P', type: 'openai-compatible' });
	db.prepare("UPDATE providers SET id = 'p1'").run();
	createModel(db, { providerId: 'p1', modelId: 'm1' });
	model.systems.length = 0;
	await writeConcept(
		db,
		'user',
		'u1',
		'user/preferences.md',
		{ frontmatter: { title: 'Preferences' }, body: '- Prefers metric units.' },
		{ author: 'user:u1', userId: 'u1' }
	);
});

/** The system prompt of a one-message turn in a new conversation. */
async function systemPromptOf(input: Parameters<typeof createConversation>[2]): Promise<string> {
	const conversation = createConversation(db, 'u1', {
		providerId: 'p1',
		modelId: 'm1',
		title: 'Chat',
		private: false,
		...input
	});
	const turn = await runChatTurn('u1', conversation, {
		message: { id: `m-${Math.random()}`, role: 'user', parts: [{ type: 'text', text: 'Hi' }] }
	});
	await turn.response.text();
	await turn.outcome;
	expect(model.systems).toHaveLength(1);
	return model.systems[0];
}

describe('learned preferences in a chat turn', () => {
	it('reaches a chat with memory on', async () => {
		const system = await systemPromptOf({});
		expect(system).toContain('## Learned preferences');
		expect(system).toContain('- Prefers metric units.');
	});

	it('reaches a persona chat with its own system prompt', async () => {
		const system = await systemPromptOf({ systemPrompt: 'You are a gardener.' });
		expect(system).toContain('You are a gardener.');
		expect(system).toContain('- Prefers metric units.');
	});

	it('stays out of a chat with memory off', async () => {
		expect(await systemPromptOf({ memoryEnabled: false })).not.toContain('Learned preferences');
	});

	it('stays out when the user turned it off', async () => {
		setUserSetting(db, 'u1', 'learnedPreferencesInPrompt', false);
		expect(await systemPromptOf({})).not.toContain('Learned preferences');
	});

	it('stays out of hidden agent runs, so memory agents never read their own note', async () => {
		expect(await systemPromptOf({ kind: 'agent-run' })).not.toContain('Learned preferences');
	});

	it('stays out of an untrusted turn under strict memory privacy', async () => {
		setUserSetting(db, 'u1', 'strictMemoryPrivacy', true);
		expect(await systemPromptOf({})).not.toContain('Learned preferences');
	});
});
