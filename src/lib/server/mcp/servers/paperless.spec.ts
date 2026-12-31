import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.resetModules();
process.env.DATABASE_PATH = ':memory:';
process.env.APP_SECRET = 'test-secret-test-secret';

const { getDb } = await import('../../db/index.js');
const { createConversation } = await import('../../db/repo/conversations.js');
const { deletePaperlessAccount, savePaperlessAccount } = await import('../../db/repo/paperless.js');
const { isConversationPrivate } = await import('../../privacy/policy.js');
const { TurnPrivacy } = await import('../../privacy/taint.js');
const { seedPrivacyFixture } = await import('../../privacy/fixtures.js');
const { buildTools } = await import('../../tools/registry.js');
const { createPaperlessServer } = await import('./paperless.js');
const { InMemoryTransport } = await import('@modelcontextprotocol/sdk/inMemory.js');
const { createMCPClient } = await import('@ai-sdk/mcp');

const db = getDb();
const { userId } = seedPrivacyFixture(db);
const BASE = 'https://paperless.test';
const TOKEN = 'made-up-token';

type Handler = (url: URL) => { status?: number; body?: unknown; headers?: Record<string, string> };
const requests: { url: URL; init: RequestInit }[] = [];

/** A made-up Paperless with one document. */
const DOC = {
	id: 42,
	title: 'Internet contract',
	created: '2025-03-01',
	correspondent: 3,
	document_type: 5,
	tags: [7],
	content: 'Notice period: one month.',
	notes: [{ note: 'Ask for a discount' }]
};
const paperless: Handler = (url) => {
	const page = (results: unknown[]) => ({ body: { count: results.length, next: null, results } });
	switch (url.pathname) {
		case '/api/documents/':
			return page([
				{ ...DOC, __search_hit__: { highlights: '<span class="match">Notice</span>  period' } }
			]);
		case '/api/documents/42/':
			return { body: DOC };
		case '/api/correspondents/':
			return page([{ id: 3, name: 'Example Telecom', document_count: 4 }]);
		case '/api/document_types/':
			return page([{ id: 5, name: 'Contract', document_count: 9 }]);
		case '/api/tags/':
			return page([{ id: 7, name: 'Home', document_count: 2 }]);
		default:
			return { status: 404, body: { detail: 'Not found.' } };
	}
};

function stub(handler: Handler = paperless) {
	vi.stubGlobal(
		'fetch',
		vi.fn(async (input: URL | string, init: RequestInit) => {
			const url = new URL(String(input));
			requests.push({ url, init });
			const { status = 200, body, headers } = handler(url);
			return new Response(typeof body === 'string' ? body : JSON.stringify(body ?? {}), {
				status,
				headers
			});
		})
	);
}

type Ctx = Parameters<typeof createPaperlessServer>[0];

async function call(name: string, args: Record<string, unknown>, ctx: Partial<Ctx> = {}) {
	const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
	const server = createPaperlessServer({
		userId,
		role: 'user',
		workspaceDir: null,
		documentsDir: '',
		...ctx
	});
	await server.connect(serverSide);
	const client = await createMCPClient({ transport: clientSide });
	try {
		const tools = await client.tools();
		const result = (await tools[name].execute(args, {
			toolCallId: 't',
			messages: []
		} as never)) as {
			content: { text: string }[];
			isError?: boolean;
		};
		return { text: result.content[0].text, isError: result.isError === true };
	} finally {
		await client.close();
		await server.close();
	}
}

const connect = (isPrivate = false) =>
	savePaperlessAccount(db, userId, { baseUrl: BASE, token: TOKEN, private: isPrivate });

beforeEach(() => {
	requests.length = 0;
	connect();
	stub();
});
afterEach(() => vi.unstubAllGlobals());

describe('paperless tools', () => {
	it('searches with names, links and a plain excerpt', async () => {
		const { text } = await call('paperless_search', {
			query: 'notice period',
			correspondent: 'telecom',
			from: '2025-01-01'
		});
		expect(JSON.parse(text)).toEqual({
			total: 1,
			more: false,
			documents: [
				{
					id: 42,
					title: 'Internet contract',
					date: '2025-03-01',
					correspondent: 'Example Telecom',
					type: 'Contract',
					tags: ['Home'],
					url: `${BASE}/documents/42`,
					excerpt: 'Notice period'
				}
			]
		});
		expect(Object.fromEntries(requests[0].url.searchParams)).toEqual({
			query: 'notice period',
			correspondent__name__icontains: 'telecom',
			created__gte: '2025-01-01',
			page: '1',
			page_size: '10'
		});
	});

	it('lists the newest documents without a query', async () => {
		await call('paperless_search', {});
		expect(requests[0].url.searchParams.get('ordering')).toBe('-created');
	});

	it('says how to search again when nothing matches', async () => {
		stub(() => ({ body: { count: 0, next: null, results: [] } }));
		expect(JSON.parse((await call('paperless_search', { query: 'Milan' })).text).hint).toContain(
			'mila*'
		);
		expect(JSON.parse((await call('paperless_search', {})).text)).not.toHaveProperty('hint');
	});

	it('reads a document with its notes', async () => {
		const doc = JSON.parse((await call('paperless_read', { id: 42 })).text);
		expect(doc).toMatchObject({
			title: 'Internet contract',
			text: 'Notice period: one month.',
			notes: ['Ask for a discount']
		});
		expect(doc).not.toHaveProperty('next_offset');
	});

	it('reads a long document in parts', async () => {
		const content = 'a'.repeat(20_000) + 'THE END';
		stub((url) =>
			url.pathname === '/api/documents/42/' ? { body: { ...DOC, content } } : paperless(url)
		);
		const first = JSON.parse((await call('paperless_read', { id: 42 })).text);
		expect(first.next_offset).toBe(20_000);
		const rest = JSON.parse(
			(await call('paperless_read', { id: 42, offset: first.next_offset })).text
		);
		expect(rest.text).toBe('THE END');
		expect(rest).not.toHaveProperty('next_offset');
	});

	it('lists labels with their number of documents', async () => {
		const { text } = await call('paperless_labels', { kind: 'correspondents' });
		expect(JSON.parse(text)).toEqual({
			total: 1,
			items: [{ name: 'Example Telecom', documents: 4 }]
		});
	});

	it('only ever sends GET requests with the token to the connected address', async () => {
		await call('paperless_search', { query: 'x' });
		await call('paperless_read', { id: 42 });
		await call('paperless_labels', { kind: 'tags' });
		expect(requests.length).toBeGreaterThan(3);
		for (const { url, init } of requests) {
			expect(url.origin).toBe(BASE);
			expect(init.method ?? 'GET').toBe('GET');
			expect(new Headers(init.headers).get('authorization')).toBe(`Token ${TOKEN}`);
		}
	});

	it('does not follow a redirect', async () => {
		stub(() => ({ status: 302, headers: { location: 'https://elsewhere.test/login' } }));
		const res = await call('paperless_search', {});
		expect(res.isError).toBe(true);
		expect(res.text).toContain('redirects somewhere else');
		expect(requests.map((r) => r.url.origin)).toEqual([BASE]);
	});

	it('leaves out names the Paperless user may not view', async () => {
		stub((url) => (url.pathname === '/api/tags/' ? { status: 403 } : paperless(url)));
		const { text } = await call('paperless_search', {});
		const [doc] = JSON.parse(text).documents;
		expect(doc.type).toBe('Contract');
		expect(doc).not.toHaveProperty('tags');
	});

	it.each([
		[401, {}, 'didn’t accept the token'],
		[400, { query: '((' }, 'Try plain words'],
		[404, { page: 9 }, 'no more results']
	])('explains a %i answer', async (status, args, message) => {
		stub(() => ({ status }));
		const res = await call('paperless_search', args);
		expect(res.isError).toBe(true);
		expect(res.text).toContain(message);
		expect(res.text).not.toContain(TOKEN);
	});

	it('asks to connect when there is no account', async () => {
		deletePaperlessAccount(db, userId);
		const res = await call('paperless_search', {});
		expect(res.text).toContain('not connected');
		expect(requests).toEqual([]);
	});
});

describe('paperless_file', () => {
	let workspaceDir: string;
	beforeEach(async () => {
		workspaceDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'paperless-'));
	});
	afterEach(() => fsp.rm(workspaceDir, { recursive: true, force: true }));

	const serve = (body: string, disposition?: string) =>
		stub((url) =>
			url.pathname === '/api/documents/42/download/'
				? { body, headers: disposition ? { 'content-disposition': disposition } : {} }
				: paperless(url)
		);

	it('shows the document from Paperless without loading or copying its file', async () => {
		stub((url) =>
			url.pathname === '/api/documents/42/'
				? { body: { ...DOC, original_file_name: 'scan.jpg', archived_file_name: 'Contract.pdf' } }
				: paperless(url)
		);
		const { text } = await call('paperless_file', { id: 42 }, { workspaceDir });
		expect(JSON.parse(text)).toMatchObject({ name: 'Contract.pdf', path: 'paperless:42' });
		expect(requests.map((r) => r.url.pathname)).toEqual(['/api/documents/42/']);
		expect(await fsp.readdir(workspaceDir)).toEqual([]);
	});

	it('saves a copy when asked to, once', async () => {
		serve('%PDF-1', `attachment; filename*=utf-8''Z%C3%BCrich%20ticket.pdf; filename="Zurich.pdf"`);
		const first = JSON.parse(
			(await call('paperless_file', { id: 42, save_copy: true }, { workspaceDir })).text
		);
		expect(first).toMatchObject({
			name: 'Zürich ticket.pdf',
			path: 'paperless:42',
			copy: 'downloads/Z_rich_ticket.pdf'
		});
		expect(await fsp.readFile(path.join(workspaceDir, first.copy), 'utf8')).toBe('%PDF-1');
		const again = JSON.parse(
			(await call('paperless_file', { id: 42, save_copy: true }, { workspaceDir })).text
		);
		expect(again.copy).toBe(first.copy);

		serve('%PDF-2', 'attachment; filename="Zürich ticket.pdf"'.replace('ü', '_'));
		const other = JSON.parse(
			(await call('paperless_file', { id: 42, save_copy: true }, { workspaceDir })).text
		);
		expect(other.copy).toBe('downloads/Z_rich_ticket-2.pdf');
	});

	it('keeps a hostile or long name inside the folder, with its extension', async () => {
		serve('x', `attachment; filename="../../${'a'.repeat(300)}.pdf"`);
		const { copy: saved } = JSON.parse(
			(await call('paperless_file', { id: 42, save_copy: true }, { workspaceDir })).text
		);
		expect(saved).toMatch(/^downloads\/a{100}\.pdf$/);
		expect(await fsp.readdir(workspaceDir)).toEqual(['downloads']);
	});

	it('names a file Paperless gives no name', async () => {
		serve('x');
		const { text } = await call('paperless_file', { id: 42, save_copy: true }, { workspaceDir });
		expect(JSON.parse(text).copy).toBe('downloads/document-42.pdf');
	});

	it('explains a missing document and a missing workspace', async () => {
		const missing = await call('paperless_file', { id: 9 }, { workspaceDir });
		expect(missing.isError).toBe(true);
		expect(missing.text).toContain('There is no document 9');
		requests.length = 0;
		const outside = await call('paperless_file', { id: 42 });
		expect(outside.isError).toBe(true);
		expect(requests).toEqual([]);
	});

	it('refuses private documents to an untrusted turn', async () => {
		connect(true);
		const res = await call('paperless_file', { id: 42, save_copy: true }, { workspaceDir });
		expect(res.isError).toBe(true);
		expect(requests).toEqual([]);
		expect(await fsp.readdir(workspaceDir)).toEqual([]);
	});
});

describe('who gets the paperless tools', () => {
	const offered = async (input: Partial<Parameters<typeof buildTools>[0]> = {}) => {
		const built = await buildTools({ userId, memoryEnabled: false, ...input } as never);
		await built.close();
		return Object.values(built.toolToServer).includes('paperless');
	};
	const turn = (trust: 'trusted' | 'untrusted') => {
		const conversation = createConversation(db, userId, { title: 'chat' });
		const privacy = new TurnPrivacy(db, userId, { conversationId: conversation.id, trust });
		return { conversation, ctx: { conversationId: conversation.id, privacy, trust } };
	};

	it('offers them only once connected', async () => {
		expect(await offered()).toBe(true);
		deletePaperlessAccount(db, userId);
		expect(await offered()).toBe(false);
	});

	it('keeps private documents to trusted turns', async () => {
		connect(true);
		expect(await offered()).toBe(false);
		expect(await offered(turn('untrusted').ctx)).toBe(false);
		expect(await offered(turn('trusted').ctx)).toBe(true);
	});

	it('refuses a private call from an untrusted turn without asking Paperless', async () => {
		connect(true);
		const { conversation, ctx } = turn('untrusted');
		expect((await call('paperless_read', { id: 42 }, ctx)).isError).toBe(true);
		expect(requests).toEqual([]);
		expect(isConversationPrivate(db, conversation.id)).toBe(false);
	});

	it('makes a trusted chat private when it reads private documents', async () => {
		connect(true);
		const { conversation, ctx } = turn('trusted');
		expect((await call('paperless_read', { id: 42 }, ctx)).isError).toBe(false);
		expect(isConversationPrivate(db, conversation.id)).toBe(true);
	});
});
