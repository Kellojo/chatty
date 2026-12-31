import { isHttpError } from '@sveltejs/kit';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

process.env.DATABASE_PATH = ':memory:';
process.env.APP_SECRET = 'test-secret-test-secret';

const { closeDb, getDb } = await import('$lib/server/db/index.js');
const { getPaperlessAccount, getPaperlessCredentials } =
	await import('$lib/server/db/repo/paperless.js');
const { DELETE, PATCH, PUT } = await import('./+server.js');

async function call(handler: unknown, userId: string, method: string, body?: unknown) {
	const event = {
		locals: { user: { id: userId, role: 'user' }, session: null },
		request: new Request('http://localhost/api/paperless', {
			method,
			body: body === undefined ? undefined : JSON.stringify(body)
		})
	};
	try {
		const res = await (handler as (e: unknown) => Promise<Response>)(event);
		return { status: res.status, text: await res.text() };
	} catch (e) {
		if (isHttpError(e)) return { status: e.status, text: e.body.message };
		throw e;
	}
}

const fetchMock = vi.fn();
const answer = (body: unknown, status = 200) =>
	fetchMock.mockImplementation(async () => new Response(JSON.stringify(body), { status }));

beforeEach(() => {
	closeDb();
	getDb()
		.prepare(
			`INSERT INTO "user" (id, email, name, "emailVerified", "createdAt", "updatedAt", role) VALUES
			 ('u1', 'd@e.f', 'One', 0, 0, 0, 'user'),
			 ('u2', 'g@h.i', 'Two', 0, 0, 0, 'user')`
		)
		.run();
	vi.stubGlobal('fetch', fetchMock);
	answer({ count: 0, next: null, results: [] });
});
afterEach(() => {
	vi.unstubAllGlobals();
	fetchMock.mockReset();
});

const input = { url: 'https://paperless.test/dashboard/', token: ' made-up-token ' };

describe('/api/paperless', () => {
	it('stores a working connection encrypted, for that user only', async () => {
		const res = await call(PUT, 'u1', 'PUT', input);
		expect(res.status).toBe(200);
		expect(res.text).not.toContain('made-up-token');
		expect(getPaperlessCredentials(getDb(), 'u1')).toEqual({
			baseUrl: 'https://paperless.test',
			private: false,
			token: 'made-up-token'
		});
		expect(JSON.stringify(getDb().prepare('SELECT * FROM paperless_accounts').all())).not.toContain(
			'made-up-token'
		);
		expect(getPaperlessAccount(getDb(), 'u2')).toBeNull();
	});

	it('saves nothing when the token or address is wrong', async () => {
		answer({ detail: 'Invalid token.' }, 401);
		expect(await call(PUT, 'u1', 'PUT', input)).toEqual({
			status: 400,
			text: 'Paperless didn’t accept the token'
		});
		answer({ hello: 'world' });
		expect((await call(PUT, 'u1', 'PUT', input)).text).toContain('didn’t answer like Paperless');
		expect(getPaperlessAccount(getDb(), 'u1')).toBeNull();
	});

	it.each(['ftp://paperless.test', 'paperless.test', 'https://user:pw@paperless.test'])(
		'refuses the address %s without a request',
		async (url) => {
			expect((await call(PUT, 'u1', 'PUT', { ...input, url })).status).toBe(400);
			expect(fetchMock).not.toHaveBeenCalled();
		}
	);

	it.each(['http://127.0.0.1:8000', 'http://169.254.169.254', 'http://[::1]:8000'])(
		'does not connect to %s',
		async (url) => {
			expect((await call(PUT, 'u1', 'PUT', { ...input, url })).text).toContain('localhost');
			expect(fetchMock).not.toHaveBeenCalled();
		}
	);

	it('changes and deletes only the caller’s connection', async () => {
		await call(PUT, 'u1', 'PUT', input);
		expect((await call(PATCH, 'u2', 'PATCH', { private: true })).status).toBe(404);
		await call(DELETE, 'u2', 'DELETE');
		expect(getPaperlessAccount(getDb(), 'u1')?.private).toBe(false);
		await call(PATCH, 'u1', 'PATCH', { private: true });
		expect(getPaperlessAccount(getDb(), 'u1')?.private).toBe(true);
		await call(DELETE, 'u1', 'DELETE');
		expect(getPaperlessAccount(getDb(), 'u1')).toBeNull();
	});
});
