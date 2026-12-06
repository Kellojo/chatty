import http from 'node:http';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.resetModules();
process.env.DATABASE_PATH = ':memory:';
process.env.APP_SECRET = 'test-secret-test-secret';
// The fixture server listens on 127.0.0.1, which the SSRF guard blocks by default.
process.env.ALLOW_PRIVATE_NETWORK_FETCH = 'true';

/** Firecrawl stand-in: the fetch tool's fallback is what's under test, not the client. */
const renderPage = vi.fn();
const renderRefusal = vi.fn(async (): Promise<string | null> => null);
let configured = true;
vi.doMock('../../scrape/service.js', () => ({
	isRenderingConfigured: () => configured,
	renderPage,
	renderRefusal
}));

const { createWebfetchServer } = await import('./webfetch.js');
const { InMemoryTransport } = await import('@modelcontextprotocol/sdk/inMemory.js');
const { createMCPClient } = await import('@ai-sdk/mcp');

const filler = Array.from(
	{ length: 30 },
	(_, i) => `<p>Paragraph ${i} with enough words in it.</p>`
).join('');

let httpServer: http.Server;
let base = '';

beforeAll(async () => {
	httpServer = http.createServer((req, res) => {
		const html = (status: number, body: string) =>
			res.writeHead(status, { 'content-type': 'text/html; charset=utf-8' }).end(body);
		if (req.url === '/blocked') return html(403, '<title>Just a moment...</title>');
		if (req.url === '/missing') return html(404, 'Not found');
		if (req.url === '/shell') {
			return html(
				200,
				'<html><body><div id="root"></div><script src="/app.js"></script></body></html>'
			);
		}
		if (req.url === '/thin') {
			return html(
				200,
				`<html><body><h1>Events</h1>${filler.slice(0, 300)}<script></script></body></html>`
			);
		}
		if (req.url === '/menu.pdf') {
			res.writeHead(200, { 'content-type': 'application/pdf' }).end(Buffer.from('%PDF-1.4\0'));
			return;
		}
		html(200, `<html><head><title>Plain</title></head><body>${filler}</body></html>`);
	});
	await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
	const addr = httpServer.address();
	base = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`;
});

afterAll(async () => {
	await new Promise((resolve) => httpServer.close(resolve));
});

beforeEach(() => {
	configured = true;
	renderPage.mockReset();
	renderRefusal.mockReset();
	renderRefusal.mockResolvedValue(null);
});

async function callFetch(args: Record<string, unknown>) {
	const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
	const server = createWebfetchServer();
	await server.connect(serverTransport);
	const client = await createMCPClient({ transport: clientTransport, maxRetries: 0 });
	try {
		const tools = await client.tools();
		const tool = tools.fetch as unknown as {
			execute: (input: unknown, opts: unknown) => Promise<unknown>;
			inputSchema: { jsonSchema: { properties: Record<string, unknown> } };
		};
		const result = (await tool.execute(args, { toolCallId: 't1', messages: [] })) as {
			content?: Array<{ text?: string }>;
			isError?: boolean;
		};
		return {
			text: result.content?.[0]?.text ?? '',
			isError: !!result.isError,
			properties: Object.keys(tool.inputSchema.jsonSchema.properties)
		};
	} finally {
		await client.close();
		await server.close();
	}
}

const renderedHtml = (body: string, url: string) => ({
	kind: 'html',
	url,
	html: `<html><head><title>Rendered</title></head><body>${body}</body></html>`
});

describe('fetch with Firecrawl', () => {
	it('reads ordinary pages itself, without rendering', async () => {
		const out = await callFetch({ url: `${base}/` });
		expect(out.text).toContain('Paragraph 29');
		expect(renderPage).not.toHaveBeenCalled();
	});

	it('renders a page behind a bot wall', async () => {
		renderPage.mockResolvedValue(renderedHtml('<p>Past the wall</p>', `${base}/blocked`));
		const out = await callFetch({ url: `${base}/blocked` });
		expect(out.text).toMatch(/^\[Loaded in a browser via Firecrawl: the site turned/);
		expect(out.text).toContain('Past the wall');
		expect(renderPage.mock.calls[0][2]).toBe('html');
	});

	it('does not spend a credit on an ordinary error status', async () => {
		const out = await callFetch({ url: `${base}/missing` });
		expect(out.isError).toBe(true);
		expect(out.text).toContain('status 404');
		expect(renderPage).not.toHaveBeenCalled();
	});

	it('renders app shells and documents', async () => {
		renderPage.mockResolvedValueOnce(renderedHtml('<p>Built by scripts</p>', `${base}/shell`));
		const shell = await callFetch({ url: `${base}/shell` });
		expect(shell.text).toContain('builds its content with JavaScript');
		expect(shell.text).toContain('Built by scripts');

		renderPage.mockResolvedValueOnce({
			kind: 'document',
			url: `${base}/menu.pdf`,
			markdown: '# Menu\n\nSoup'
		});
		const doc = await callFetch({ url: `${base}/menu.pdf` });
		expect(doc.text).toContain('a document, as text');
		expect(doc.text).toContain('# Menu');
		expect(renderPage.mock.calls[1][2]).toBe('document');
	});

	it('falls back to the plain page, saying why, when rendering fails', async () => {
		renderPage.mockRejectedValue(new Error('Firecrawl credits are used up'));
		const out = await callFetch({ url: `${base}/shell` });
		expect(out.isError).toBe(false);
		expect(out.text).toContain(
			'[Firecrawl could not load the page: Firecrawl credits are used up.]'
		);

		const blocked = await callFetch({ url: `${base}/blocked` });
		expect(blocked.isError).toBe(true);
		expect(blocked.text).toContain('status 403');
		expect(blocked.text).toContain('credits are used up');
	});

	it('never sends refused URLs, and says so', async () => {
		renderRefusal.mockResolvedValue('the host is not public, so it is not sent to Firecrawl');
		const out = await callFetch({ url: `${base}/shell` });
		expect(renderPage).not.toHaveBeenCalled();
		expect(out.text).toContain('the host is not public');
	});

	it('hints at render for thin pages, and renders when the model asks', async () => {
		const thin = await callFetch({ url: `${base}/thin` });
		expect(thin.text).toContain('call fetch again with render: true');
		expect(renderPage).not.toHaveBeenCalled();

		renderPage.mockResolvedValue(renderedHtml('<p>All 40 events</p>', `${base}/thin`));
		const asked = await callFetch({ url: `${base}/thin`, render: true });
		expect(asked.text).toContain('Firecrawl: as asked');
		expect(asked.text).toContain('All 40 events');
	});

	it('offers render and documents only when Firecrawl is set up', async () => {
		expect((await callFetch({ url: `${base}/` })).properties).toContain('render');
		configured = false;
		const plain = await callFetch({ url: `${base}/menu.pdf` });
		expect(plain.properties).not.toContain('render');
		expect(plain.text).toContain('fs_curl');
		expect(renderPage).not.toHaveBeenCalled();
	});
});
