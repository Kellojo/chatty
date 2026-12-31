import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'chatty-jobs-'));
process.env.DATABASE_PATH = ':memory:';
process.env.APP_SECRET = 'test-secret-test-secret';
process.env.WORKSPACES_VOLUME = root;

const { closeDb, getDb } = await import('./db/index.js');
const { createConversation } = await import('./db/repo/conversations.js');
const { createMessage } = await import('./db/repo/messages.js');
const { enqueueMessage } = await import('./db/repo/queued-messages.js');
const { agentWorkspace } = await import('./workspaces.js');
const { ensureBoard } = await import('./boards/repo.js');
const { applyOps } = await import('./boards/service.js');
const { createAttachment, getAttachment, linkAttachmentsToMessage } =
	await import('./db/repo/attachments.js');
const {
	cleanupOrphanAttachments,
	expireAgentQuestions,
	gcIdleAgentWorkspaces,
	pruneAgentRunChats,
	runAutoSettle
} = await import('./jobs.js');
const { createAgent } = await import('./db/repo/agents.js');
const { createAgentRun, finishAgentRun, getAgentRun } = await import('./db/repo/agent-runs.js');
const { getConversation, settleConversation } = await import('./db/repo/conversations.js');

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.now();

async function writeFile(conversationId: string, name: string, ageMs: number): Promise<string> {
	const dir = path.join(root, conversationId, 'attachments');
	await fsp.mkdir(dir, { recursive: true });
	const file = path.join(dir, name);
	await fsp.writeFile(file, 'x');
	const at = new Date(NOW - ageMs);
	await fsp.utimes(file, at, at);
	return file;
}

const exists = (file: string) =>
	fsp.stat(file).then(
		() => true,
		() => false
	);

function attach(conversationId: string, name: string) {
	return createAttachment(getDb(), {
		kind: 'image',
		path: path.join(conversationId, 'attachments', name),
		mime: 'image/png',
		sha256: 'x'
	});
}

beforeEach(async () => {
	closeDb();
	await fsp.rm(root, { recursive: true, force: true });
	await fsp.mkdir(root, { recursive: true });
	getDb()
		.prepare(
			`INSERT INTO "user" (id, email, name, "emailVerified", "createdAt", "updatedAt", role)
			 VALUES ('u1', 'a@b.c', 'A', 0, 0, 0, 'user')`
		)
		.run();
});

afterAll(async () => {
	closeDb();
	await fsp.rm(root, { recursive: true, force: true });
});

describe('cleanupOrphanAttachments', () => {
	it('removes stale unsent uploads and files without a row, keeping the rest', async () => {
		const db = getDb();
		const conv = createConversation(db, 'u1').id;
		const message = createMessage(db, { conversationId: conv, role: 'user', parts: [] });

		const sentFile = await writeFile(conv, 'sent.png', 3 * DAY);
		const sent = attach(conv, 'sent.png');
		linkAttachmentsToMessage(db, message.id, [sent.id]);
		const staleFile = await writeFile(conv, 'stale.png', 2 * DAY);
		const stale = attach(conv, 'stale.png');
		const freshFile = await writeFile(conv, 'fresh.png', 60_000);
		const fresh = attach(conv, 'fresh.png');
		const missing = attach(conv, 'missing.png');
		const orphanFile = await writeFile(conv, 'orphan.png', 2 * 60 * 60 * 1000);
		const justWritten = await writeFile(conv, 'uploading.png', 1000);
		// Left behind by a conversation that was deleted.
		const goneConvFile = await writeFile('deleted-conv', 'old.png', 5 * DAY);

		const result = await cleanupOrphanAttachments(db, { now: NOW });

		expect(result).toEqual({ unlinkedRows: 2, orphanFiles: 2 });
		expect(getAttachment(db, sent.id)).toBeDefined();
		expect(await exists(sentFile)).toBe(true);
		expect(getAttachment(db, stale.id)).toBeUndefined();
		expect(await exists(staleFile)).toBe(false);
		expect(getAttachment(db, fresh.id)).toBeDefined();
		expect(await exists(freshFile)).toBe(true);
		expect(getAttachment(db, missing.id)).toBeUndefined();
		expect(await exists(orphanFile)).toBe(false);
		expect(await exists(justWritten)).toBe(true);
		expect(await exists(goneConvFile)).toBe(false);
	});

	it('cleans up files whose row was cascade-deleted with its message', async () => {
		const db = getDb();
		const conv = createConversation(db, 'u1').id;
		const message = createMessage(db, { conversationId: conv, role: 'user', parts: [] });
		const file = await writeFile(conv, 'pic.png', 2 * DAY);
		linkAttachmentsToMessage(db, message.id, [attach(conv, 'pic.png').id]);
		expect((await cleanupOrphanAttachments(db, { now: NOW })).orphanFiles).toBe(0);
		db.prepare('DELETE FROM messages WHERE id = ?').run(message.id);
		expect((await cleanupOrphanAttachments(db, { now: NOW })).orphanFiles).toBe(1);
		expect(await exists(file)).toBe(false);
	});

	it('keeps images on a canvas, also after their item is removed', async () => {
		const db = getDb();
		const conv = createConversation(db, 'u1').id;
		const board = ensureBoard(db, conv);
		const file = await writeFile(conv, 'canvas.png', 3 * DAY);
		const row = attach(conv, 'canvas.png');
		applyOps(
			db,
			'u1',
			board.id,
			[{ op: 'add', id: 'i1', type: 'image', x: 0, y: 0, props: { attachmentId: row.id } }],
			{ kind: 'user' }
		);
		const kept = { unlinkedRows: 0, orphanFiles: 0 };
		expect(await cleanupOrphanAttachments(db, { now: NOW })).toEqual(kept);
		applyOps(db, 'u1', board.id, [{ op: 'delete', id: 'i1' }], { kind: 'user' });
		expect(await cleanupOrphanAttachments(db, { now: NOW })).toEqual(kept);
		expect(getAttachment(db, row.id)).toBeDefined();
		expect(await exists(file)).toBe(true);
	});

	it('keeps attachments of messages waiting in the queue', async () => {
		const db = getDb();
		const conv = createConversation(db, 'u1').id;
		const file = await writeFile(conv, 'queued.png', 3 * DAY);
		const row = attach(conv, 'queued.png');
		const url = `/api/conversations/${conv}/attachments/${row.id}`;
		enqueueMessage(db, conv, {
			text: 'look',
			files: [{ type: 'file', mediaType: 'image/png', filename: 'queued.png', url }]
		});
		expect((await cleanupOrphanAttachments(db, { now: NOW })).unlinkedRows).toBe(0);
		expect(getAttachment(db, row.id)).toBeDefined();
		expect(await exists(file)).toBe(true);
	});

	it('keeps unlinked images of agent-run conversations', async () => {
		const db = getDb();
		const conv = createConversation(db, 'u1').id;
		db.prepare("UPDATE conversations SET kind = 'agent-run' WHERE id = ?").run(conv);
		const file = await writeFile(conv, 'generated.png', 3 * DAY);
		const row = attach(conv, 'generated.png');
		expect(await cleanupOrphanAttachments(db, { now: NOW })).toEqual({
			unlinkedRows: 0,
			orphanFiles: 0
		});
		expect(getAttachment(db, row.id)).toBeDefined();
		expect(await exists(file)).toBe(true);
	});
});

describe('agent run chats', () => {
	function dispatchedRun(status: 'success' | 'awaiting_input') {
		const db = getDb();
		const agent = createAgent(db, 'u1', { name: 'a', systemPrompt: 'x', triggerType: 'manual' });
		const conversation = createConversation(db, 'u1', { origin: 'dispatch', agentId: agent.id });
		createMessage(db, {
			conversationId: conversation.id,
			role: 'user',
			parts: [{ type: 'text', text: 'do it' }],
			status: 'complete'
		});
		const run = createAgentRun(db, {
			agentId: agent.id,
			userId: 'u1',
			trigger: 'manual',
			conversationId: conversation.id
		});
		finishAgentRun(db, run.id, status);
		return { db, conversation, run };
	}

	it('keeps the workspace of a run whose chat is still used, and removes idle ones', async () => {
		const { db, conversation, run } = dispatchedRun('success');
		const dir = agentWorkspace(run.agent_id, run.id);
		await fsp.mkdir(dir, { recursive: true });
		const old = new Date(NOW - 40 * DAY);
		await fsp.utimes(dir, old, old);
		expect(await gcIdleAgentWorkspaces(db, 30)).toEqual([]);
		expect(await exists(dir)).toBe(true);
		db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ?').run(
			NOW - 40 * DAY,
			conversation.id
		);
		expect(await gcIdleAgentWorkspaces(db, 30)).toEqual([path.basename(dir)]);
		expect(await exists(dir)).toBe(false);
	});

	it('dismisses questions left unanswered past the TTL', () => {
		const { db, run } = dispatchedRun('awaiting_input');
		expect(expireAgentQuestions(db, 7)).toBe(0);
		db.prepare('UPDATE agent_runs SET ended_at = ? WHERE id = ?').run(NOW - 8 * DAY, run.id);
		expect(expireAgentQuestions(db, 7)).toBe(1);
		expect(getAgentRun(db, run.id)!.status).toBe('dismissed');
	});

	it('never auto-settles a chat whose agent waits for an answer', () => {
		const { db, conversation } = dispatchedRun('awaiting_input');
		db.prepare('UPDATE conversations SET updated_at = ?, created_at = ? WHERE id = ?').run(
			NOW - 30 * DAY,
			NOW - 30 * DAY,
			conversation.id
		);
		runAutoSettle(db, 7);
		expect(getConversation(db, 'u1', conversation.id)!.settled_at).toBeNull();
	});

	it('trashes old settled run chats the user never replied to', () => {
		const { db, conversation } = dispatchedRun('success');
		settleConversation(db, 'u1', conversation.id, 'auto');
		db.prepare('UPDATE conversations SET settled_at = ? WHERE id = ?').run(
			NOW - 31 * DAY,
			conversation.id
		);
		// One the user replied to is kept.
		const replied = dispatchedRun('success');
		createMessage(db, {
			conversationId: replied.conversation.id,
			role: 'user',
			parts: [{ type: 'text', text: 'thanks' }],
			status: 'complete'
		});
		settleConversation(db, 'u1', replied.conversation.id, 'auto');
		db.prepare('UPDATE conversations SET settled_at = ? WHERE id = ?').run(
			NOW - 31 * DAY,
			replied.conversation.id
		);

		expect(pruneAgentRunChats(db, 30)).toBe(1);
		expect(getConversation(db, 'u1', conversation.id)).toBeUndefined();
		expect(getConversation(db, 'u1', replied.conversation.id)).toBeDefined();
	});
});
