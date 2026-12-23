import { beforeEach, describe, expect, it } from 'vitest';
import { isHttpError } from '@sveltejs/kit';

process.env.DATABASE_PATH = ':memory:';
process.env.APP_SECRET = 'test-secret-test-secret';

const { closeDb, getDb } = await import('$lib/server/db/index.js');
const { createConversation } = await import('$lib/server/db/repo/conversations.js');
const { ensureBoard, ensureBoardForConversationOwner, getBoardByConversation } =
	await import('$lib/server/boards/repo.js');
const { PUT } = await import('./+server.js');

async function put(userId: string | null, id: string, body: unknown): Promise<number> {
	const url = new URL(`http://localhost/api/conversations/${id}/view`);
	const event = {
		locals: { user: userId ? { id: userId, role: 'user' } : null, session: null },
		params: { id },
		request: new Request(url, { method: 'PUT', body: JSON.stringify(body) }),
		url
	};
	try {
		return (await PUT(event as never)).status;
	} catch (e) {
		if (isHttpError(e)) return e.status;
		throw e;
	}
}

const lastView = (id: string) => getBoardByConversation(getDb(), id)?.last_view;

let id: string;

beforeEach(() => {
	closeDb();
	const db = getDb();
	db.prepare(
		`INSERT INTO "user" (id, email, name, "emailVerified", "createdAt", "updatedAt", role) VALUES
		 ('u1', 'a@b.c', 'A', 0, 0, 0, 'user'),
		 ('u2', 'd@e.f', 'D', 0, 0, 0, 'user')`
	).run();
	id = createConversation(db, 'u1').id;
});

describe('PUT /api/conversations/[id]/view', () => {
	it('remembers the view last switched to', async () => {
		ensureBoard(getDb(), id);
		expect(lastView(id)).toBe('canvas');
		expect(await put('u1', id, { view: 'chat' })).toBe(200);
		expect(lastView(id)).toBe('chat');
		expect(await put('u1', id, { view: 'canvas' })).toBe(200);
		expect(lastView(id)).toBe('canvas');
	});

	it('creates no canvas for a chat without one', async () => {
		expect(await put('u1', id, { view: 'canvas' })).toBe(200);
		expect(lastView(id)).toBeUndefined();
	});

	it('refuses signed-out users, other users and unknown views', async () => {
		ensureBoard(getDb(), id);
		expect(await put(null, id, { view: 'chat' })).toBe(401);
		expect(await put('u2', id, { view: 'chat' })).toBe(404);
		expect(await put('u1', id, { view: 'list' })).toBe(400);
		expect(lastView(id)).toBe('canvas');
	});
});

describe('a canvas the AI starts', () => {
	it('leaves the user on the chat, and later calls keep their choice', async () => {
		ensureBoardForConversationOwner(getDb(), 'u1', id);
		expect(lastView(id)).toBe('chat');
		await put('u1', id, { view: 'canvas' });
		ensureBoardForConversationOwner(getDb(), 'u1', id);
		expect(lastView(id)).toBe('canvas');
	});
});
