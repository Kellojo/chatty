import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';

/**
 * The requests log (Usage → Requests) gets exactly one row per model call of a
 * chat reply, also when the provider streams an error or the reply is stopped.
 */

process.env.DATABASE_PATH = ':memory:';
process.env.APP_SECRET = 'test-secret-test-secret';
process.env.WORKSPACES_VOLUME = fs.mkdtempSync(path.join(os.tmpdir(), 'step-log-'));

let mode: 'error-chunk' | 'slow' = 'error-chunk';

vi.mock('../llm/registry.js', async () => {
	const { MockLanguageModelV3 } = await import('ai/test');
	const { simulateReadableStream } = await import('ai');
	const usage = {
		inputTokens: { total: 7, noCache: 7, cacheRead: undefined, cacheWrite: undefined },
		outputTokens: { total: 3, text: 3, reasoning: undefined }
	};
	const model = new MockLanguageModelV3({
		doStream: async () => {
			const chunks =
				mode === 'error-chunk'
					? [
							{ type: 'stream-start', warnings: [] },
							{ type: 'error', error: new Error('provider exploded') },
							{ type: 'finish', finishReason: { unified: 'error', raw: undefined }, usage }
						]
					: [
							{ type: 'stream-start', warnings: [] },
							{ type: 'text-start', id: 't1' },
							...Array.from({ length: 50 }, () => ({ type: 'text-delta', id: 't1', delta: 'a' })),
							{ type: 'text-end', id: 't1' },
							{ type: 'finish', finishReason: { unified: 'stop', raw: undefined }, usage }
						];
			return {
				stream: simulateReadableStream({
					chunks: chunks as never[],
					chunkDelayInMs: mode === 'slow' ? 20 : 0
				})
			};
		}
	});
	return {
		resolveModel: () => model,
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
const { handleChatRequest } = await import('./service.js');
const { abortStream } = await import('./streams.js');
const { createConversation } = await import('../db/repo/conversations.js');
const { createProvider } = await import('../db/repo/providers.js');
const { createModel } = await import('../db/repo/models.js');

type Db = ReturnType<typeof getDb>;

function seed(db: Db) {
	db.prepare(
		"INSERT INTO \"user\" (id, name, email, emailVerified, createdAt, updatedAt, role) VALUES ('u1', 'A', 'a@b.c', 0, 0, 0, 'user')"
	).run();
	createProvider(db, { name: 'P', type: 'openai-compatible' });
	db.prepare("UPDATE providers SET id = 'p1'").run();
	createModel(db, { providerId: 'p1', modelId: 'm1' });
	const conversation = createConversation(db, 'u1', { providerId: 'p1', modelId: 'm1' });
	db.prepare("UPDATE conversations SET title = 't' WHERE id = ?").run(conversation.id);
	return conversation;
}

function replyRows(db: Db, conversationId: string) {
	return db
		.prepare(
			"SELECT status, error, input_tokens, output_tokens, step_index FROM proxy_requests WHERE endpoint = 'streamText' AND conversation_id = ? ORDER BY started_at"
		)
		.all(conversationId) as {
		status: string;
		error: string | null;
		input_tokens: number | null;
		output_tokens: number | null;
		step_index: number;
	}[];
}

describe('reply step logging', () => {
	it('logs a streamed provider error once, failed, with its usage', async () => {
		mode = 'error-chunk';
		const db = getDb();
		try {
			const conversation = seed(db);
			const res = await handleChatRequest('u1', {
				conversationId: conversation.id,
				message: { id: 'msg-1', role: 'user', parts: [{ type: 'text', text: 'hi' }] }
			});
			await res.text();
			await new Promise((r) => setTimeout(r, 100));

			const rows = replyRows(db, conversation.id);
			expect(rows).toHaveLength(1);
			expect(rows[0]).toMatchObject({
				status: 'failed',
				input_tokens: 7,
				output_tokens: 3,
				step_index: 0
			});
			expect(rows[0].error).toContain('provider exploded');
		} finally {
			closeDb();
		}
	});

	it('logs the model call a stop cut short', async () => {
		mode = 'slow';
		const db = getDb();
		try {
			const conversation = seed(db);
			const res = await handleChatRequest('u1', {
				conversationId: conversation.id,
				message: { id: 'msg-1', role: 'user', parts: [{ type: 'text', text: 'hi' }] }
			});
			const body = res.text();
			await new Promise((r) => setTimeout(r, 200));
			expect(abortStream(conversation.id)).toBe(true);
			await body;
			await new Promise((r) => setTimeout(r, 100));

			const rows = replyRows(db, conversation.id);
			expect(rows).toHaveLength(1);
			expect(rows[0].status).toBe('failed');
			expect(rows[0].error).toContain('stopped');
		} finally {
			closeDb();
		}
	});
});
