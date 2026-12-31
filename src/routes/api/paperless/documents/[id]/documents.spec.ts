import { isHttpError, isRedirect } from '@sveltejs/kit';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

process.env.DATABASE_PATH = ':memory:';
process.env.APP_SECRET = 'test-secret-test-secret';

const { closeDb, getDb } = await import('$lib/server/db/index.js');
const { savePaperlessAccount } = await import('$lib/server/db/repo/paperless.js');
const open = await import('./+server.js');
const file = await import('./file/+server.js');
const thumb = await import('./thumb/+server.js');

const requests: string[] = [];
let answers: Record<string, () => Response>;

async function call(handler: unknown, id: string, userId: string | null = 'u1') {
	try {
		return await (handler as (e: unknown) => Promise<Response>)({
			locals: { user: userId && { id: userId, role: 'user' }, session: null },
			params: { id }
		});
	} catch (e) {
		if (isHttpError(e)) return new Response(e.body.message, { status: e.status });
		if (isRedirect(e)) {
			return new Response(null, { status: e.status, headers: { location: e.location } });
		}
		throw e;
	}
}

beforeEach(() => {
	closeDb();
	const db = getDb();
	db.prepare(
		`INSERT INTO "user" (id, email, name, "emailVerified", "createdAt", "updatedAt", role) VALUES
		 ('u1', 'd@e.f', 'One', 0, 0, 0, 'user'), ('u2', 'g@h.i', 'Two', 0, 0, 0, 'user')`
	).run();
	savePaperlessAccount(db, 'u1', { baseUrl: 'https://p.test', token: 'made-up', private: true });
	requests.length = 0;
	answers = {
		'/api/documents/7/': () => Response.json({ id: 7, title: 'Ticket' }),
		'/api/documents/7/download/': () =>
			new Response('%PDF', {
				headers: {
					'content-type': 'application/pdf',
					'content-disposition': 'attachment; filename="Ticket.pdf"'
				}
			}),
		'/api/documents/7/thumb/': () =>
			new Response('webp', { headers: { 'content-type': 'image/webp' } })
	};
	vi.stubGlobal('fetch', async (input: URL | string) => {
		const { pathname } = new URL(String(input));
		requests.push(pathname);
		return answers[pathname]?.() ?? new Response('{}', { status: 404 });
	});
});
afterEach(() => vi.unstubAllGlobals());

describe('/api/paperless/documents/[id]', () => {
	it('serves the file for viewing, and its picture', async () => {
		const res = await call(file.GET, '7');
		expect(await res.text()).toBe('%PDF');
		expect(res.headers.get('content-type')).toBe('application/pdf');
		expect(res.headers.get('content-disposition')).toMatch(/^inline; filename="Ticket.pdf"/);
		expect((await call(thumb.GET, '7')).headers.get('content-type')).toBe('image/webp');
	});

	it('checks for the document without loading its file', async () => {
		expect((await call(file.HEAD, '7')).status).toBe(200);
		expect((await call(file.HEAD, '8')).status).toBe(404);
		expect(requests).toEqual(['/api/documents/7/', '/api/documents/8/']);
	});

	it('serves only signed-in users, from their own Paperless', async () => {
		expect((await call(file.GET, '7', null)).status).toBe(401);
		expect((await call(file.GET, '7', 'u2')).status).toBe(404);
		expect((await call(thumb.GET, '7', 'u2')).status).toBe(404);
		expect((await call(file.GET, '../users/1')).status).toBe(404);
		expect(requests).toEqual([]);
	});

	it('leads to the document in the user’s own Paperless', async () => {
		const res = await call(open.GET, '7');
		expect(res.status).toBe(302);
		expect(res.headers.get('location')).toBe('https://p.test/documents/7');
		expect((await call(open.GET, '7', null)).status).toBe(401);
		expect((await call(open.GET, '7', 'u2')).status).toBe(404);
		expect((await call(open.GET, '../users/1')).status).toBe(404);
	});

	it('never runs what a document contains', async () => {
		const html = () =>
			new Response('<script>1</script>', { headers: { 'content-type': 'text/html' } });
		answers['/api/documents/7/download/'] = html;
		answers['/api/documents/7/thumb/'] = html;
		expect((await call(file.GET, '7')).headers.get('content-security-policy')).toContain('sandbox');
		expect((await call(thumb.GET, '7')).status).toBe(502);
	});

	it('says when Paperless fails', async () => {
		answers['/api/documents/7/download/'] = () => new Response('', { status: 500 });
		expect((await call(file.GET, '7')).status).toBe(502);
	});
});
