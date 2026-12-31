import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.resetModules();
process.env.DATABASE_PATH = ':memory:';
process.env.APP_SECRET = 'test-secret-test-secret';

// Loading T3's stored copy fails offline, so pages fall back to the tool input.
vi.doMock('./client.js', async (importOriginal) => {
	const actual = await importOriginal<typeof import('./client.js')>();
	return {
		...actual,
		connectT3: vi.fn(async () => {
			throw new actual.T3ClientError('Server unreachable', 'unreachable');
		})
	};
});

const { openDatabase } = await import('../db/index.js');
const conversations = await import('../db/repo/conversations.js');
const coding = await import('../db/repo/coding-conversations.js');
const { createMessage } = await import('../db/repo/messages.js');
const { createCodingEnvironment } = await import('../db/repo/coding-environments.js');
const {
	HTML_RENDER_CSP,
	fetchHtmlRenderPage,
	injectHtmlRenderBootstrap,
	sandboxedHtmlError,
	sandboxedHtmlResponse,
	withDefaultColorScheme,
	withTruncatedNotice
} = await import('./html-render.js');

type Db = ReturnType<typeof openDatabase>;
let db: Db;
let conversationId: string;

const renderPart = (toolCallId: string, html: string, output: unknown) => ({
	type: 'dynamic-tool',
	toolName: 'mcp__t3-code__html_render',
	toolCallId,
	state: 'output-available',
	input: { title: 'Demo', height: 200, html },
	output
});

beforeEach(() => {
	db = openDatabase(':memory:');
	const now = Date.now();
	for (const id of ['u1', 'u2']) {
		db.prepare(
			`INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt, role) VALUES (?, ?, ?, 0, ?, ?, 'user')`
		).run(id, id, `${id}@example.com`, now, now);
	}
	const env = createCodingEnvironment(db, 'u1', {
		name: 'T3',
		baseUrl: 'http://t3.test',
		token: 'token'
	});
	conversationId = conversations.createConversation(db, 'u1', {
		kind: 'chat',
		title: 'Task'
	}).id;
	coding.createCodingConversation(db, {
		conversationId,
		environmentId: env.id,
		projectId: 'p1',
		projectTitle: 'Project',
		providerInstanceId: 'claudeAgent',
		model: 'claude',
		runtimeMode: 'auto',
		workspaceMode: 'local',
		baseBranch: null
	});
	coding.updateCodingConversation(db, conversationId, { threadId: 't1' });
	createMessage(db, {
		conversationId,
		role: 'assistant',
		parts: [
			renderPart('call-1', '<html><head><title>x</title></head><body>Hi</body></html>', {
				htmlRender: { attachmentId: 'att-1', title: 'Demo', height: 200 }
			}),
			renderPart('call-2', '<p>refused</p>', 'Error: page uses vh units')
		] as never
	});
});

const status = (userId: string, call: string) =>
	fetchHtmlRenderPage(db, userId, conversationId, call).then(
		() => 200,
		(e: { status: number }) => e.status
	);

describe('fetchHtmlRenderPage', () => {
	it('falls back to the tool input, with the bootstrap, when T3 is unreachable', async () => {
		const page = await fetchHtmlRenderPage(db, 'u1', conversationId, 'call-1');
		expect(page.source).toBe('local');
		expect(page.html).toContain('<head><meta charset="utf-8">');
		expect(page.html).toContain('<body>Hi</body>');
	});

	it('only serves published pages of the owner', async () => {
		expect(await status('u2', 'call-1')).toBe(404);
		expect(await status('u1', 'call-2')).toBe(404);
		expect(await status('u1', 'nope')).toBe(404);
	});
});

describe('injectHtmlRenderBootstrap', () => {
	it('goes at the start of the head', () => {
		const out = injectHtmlRenderBootstrap(
			'<!doctype html><html><head><title>t</title></head></html>'
		);
		expect(out.indexOf('id="t3-theme"')).toBeGreaterThan(out.indexOf('<head>'));
		expect(out.indexOf('id="t3-theme"')).toBeLessThan(out.indexOf('<title>'));
	});

	it('ignores a head tag inside a script', () => {
		const out = injectHtmlRenderBootstrap('<html><script>"<head>"</script><body></body></html>');
		expect(out.startsWith('<html><head><meta charset="utf-8">')).toBe(true);
	});

	it('adds a head to fragments and keeps an existing charset', () => {
		const out = injectHtmlRenderBootstrap('<meta charset="utf-8"><p>x</p>');
		expect(out.startsWith('<!doctype html><head><meta name="viewport"')).toBe(true);
	});
});

describe('withDefaultColorScheme', () => {
	const meta = (content: string) => `<meta name="color-scheme" content="${content}">`;

	it('follows the system theme unless a scheme is picked', () => {
		const html = '<!doctype html><html><head><title>t</title></head><body>x</body></html>';
		expect(withDefaultColorScheme(html)).toContain(`<head>${meta('light dark')}<title>`);
		expect(withDefaultColorScheme(html, 'dark')).toContain(`<head>${meta('dark')}<title>`);
	});

	it("keeps the page's own scheme", () => {
		const html = `<html><head><meta name='color-scheme' content='light'></head></html>`;
		expect(withDefaultColorScheme(html, 'dark')).toBe(html);
		const css = '<html><head><style>:root{color-scheme: dark}</style></head></html>';
		expect(withDefaultColorScheme(css, 'light')).toBe(css);
	});

	it('ignores a scheme inside comments or scripts, and adds a head when missing', () => {
		const html = `<!-- <meta name="color-scheme" content="light"> --><p>hi</p>`;
		const out = withDefaultColorScheme(html, 'light');
		expect(out).toBe(`<!doctype html><head>${meta('light')}</head>${html}`);
	});
});

describe('withTruncatedNotice', () => {
	it('appends a status note after the page', () => {
		const out = withTruncatedNotice('<p>half a pa');
		expect(out.startsWith('<p>half a pa')).toBe(true);
		expect(out).toContain('role="status"');
	});
});

describe('sandboxedHtmlResponse', () => {
	const page = (dest?: string) =>
		sandboxedHtmlResponse(
			new Request('http://chatty.test/api/boards/b/items/i/html?v=2&x="', {
				headers: dest ? { 'sec-fetch-dest': dest } : {}
			}),
			'<p>page</p>'
		);

	it.each(['iframe', undefined])('serves the page without network access (%s)', async (dest) => {
		const res = page(dest);
		const csp = res.headers.get('content-security-policy') ?? '';
		expect(csp).toContain("default-src 'none'");
		expect(csp).not.toMatch(/https?:|\*/);
		expect(await res.text()).toBe('<p>page</p>');
	});

	it('frames a page opened in its own tab, so it cannot navigate away with data', async () => {
		const res = page('document');
		expect(res.headers.get('content-security-policy')).toContain("frame-src 'self'");
		const html = await res.text();
		expect(html).toContain('src="?v=2&#38;x=%22"');
		expect(html).toContain('sandbox="allow-scripts allow-forms allow-downloads"');
		expect(html).not.toContain('<p>page</p>');
	});
});

describe('sandboxedHtmlError', () => {
	it('escapes the message and keeps the sandbox', async () => {
		const res = sandboxedHtmlError(404, '<b>gone</b>');
		expect(res.status).toBe(404);
		expect(res.headers.get('content-security-policy')).toBe(HTML_RENDER_CSP);
		expect(await res.text()).toContain('&#60;b&#62;gone&#60;/b&#62;');
	});
});
