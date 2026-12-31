import http from 'node:http';
import type net from 'node:net';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

// The live tests need a Playwright browser server of the same version:
//   BROWSER_PROXY=http://127.0.0.1:3131 PORT=3555 HOST=127.0.0.1 node docker/browser/server.mjs
//   BROWSER_IT_WS_URL=ws://127.0.0.1:3555/ pnpm exec vitest run --project server browser.spec
// With BROWSER_IT_STRICT=1 too, private access stays off and only the check that
// the browser can't reach loopback runs (the other live tests need loopback pages).
const LIVE_WS_URL = process.env.BROWSER_IT_WS_URL;
const STRICT = LIVE_WS_URL && process.env.BROWSER_IT_STRICT === '1';

vi.resetModules();
process.env.DATABASE_PATH = ':memory:';
process.env.APP_SECRET = 'test-secret-test-secret';
process.env.WORKSPACES_VOLUME = '.test-workspaces-browser';
if (LIVE_WS_URL) {
	process.env.BROWSER_WS_URL = LIVE_WS_URL;
	process.env.BROWSER_PROXY_PORT = '3131';
	// The test pages are served from loopback.
	process.env.ALLOW_PRIVATE_NETWORK_FETCH = STRICT ? 'false' : 'true';
} else {
	delete process.env.BROWSER_WS_URL;
}

const { createBrowserServer } = await import('./browser.js');
const { InMemoryTransport } = await import('@modelcontextprotocol/sdk/inMemory.js');
const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
const { getDb } = await import('../../db/index.js');
const { getAttachment } = await import('../../db/repo/attachments.js');
const sessions = await import('../../browser/sessions.js');

type Result = {
	content: Array<{ type: string; text?: string }>;
	isError?: boolean;
	structuredContent?: Record<string, unknown>;
};

async function connect(conversationId: string | null, workspaceDir: string | null = null) {
	const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
	const server = createBrowserServer({
		userId: 'u1',
		role: 'user',
		workspaceDir,
		documentsDir: '',
		conversationId
	});
	await server.connect(serverTransport);
	const client = new Client({ name: 'test', version: '1' });
	await client.connect(clientTransport);
	return {
		client,
		call: async (name: string, args: Record<string, unknown> = {}) =>
			(await client.callTool({ name, arguments: args })) as Result,
		close: async () => {
			await client.close();
			await server.close();
		}
	};
}

const textOf = (r: Result) => r.content.map((c) => c.text ?? '').join('\n');

describe('browser tools', () => {
	it('offers no tool that runs page scripts', async () => {
		const c = await connect('conv-tools');
		const { tools } = await c.client.listTools();
		const names = tools.map((t) => t.name);
		expect(names).toContain('browser_open');
		expect(names.some((n) => /evaluate|run_code|upload/.test(n))).toBe(false);
		await c.close();
	});

	it('refuses non-web URLs before touching the browser', async () => {
		const c = await connect('conv-schemes');
		for (const url of ['file:///etc/passwd', 'javascript:alert(1)', 'chrome://version']) {
			const r = await c.call('browser_open', { url });
			expect(r.isError).toBe(true);
			expect(textOf(r)).toMatch(/only http and https/);
		}
		await c.close();
	});

	it('needs a chat', async () => {
		const c = await connect(null);
		const r = await c.call('browser_open', { url: 'https://example.com' });
		expect(textOf(r)).toMatch(/only available in a chat/);
		await c.close();
	});

	it.skipIf(!!LIVE_WS_URL)('says when no browser is set up', async () => {
		const c = await connect('conv-none');
		const r = await c.call('browser_open', { url: 'https://example.com' });
		expect(r.isError).toBe(true);
		expect(textOf(r)).toMatch(/not set up/);
		await c.close();
	});
});

describe.skipIf(!STRICT)('browser tools against a live browser, private access off', () => {
	afterAll(() => sessions.closeAllBrowserSessions());

	it('cannot reach loopback, even though the browser runs there', { timeout: 60_000 }, async () => {
		const site = http.createServer((_req, res) => res.end('<title>secret</title>'));
		await new Promise<void>((r) => site.listen(0, '127.0.0.1', r));
		const port = (site.address() as net.AddressInfo).port;
		const c = await connect('conv-strict');
		for (const host of ['127.0.0.1', 'localhost']) {
			const r = await c.call('browser_open', { url: `http://${host}:${port}/` });
			expect(r.isError, host).toBe(true);
			expect(textOf(r)).toMatch(/blocked/);
		}
		await c.close();
		await new Promise<void>((r) => site.close(() => r()));
	});
});

describe.skipIf(!LIVE_WS_URL || STRICT)('browser tools against a live browser', () => {
	const PDF = '%PDF-1.4 receipt';
	let site: http.Server;
	let base: string;
	let workerRequests = 0;

	beforeAll(async () => {
		site = http.createServer((req, res) => {
			if (req.url === '/cookie') {
				res.setHeader('set-cookie', 'who=a; Path=/');
				res.end('<title>Cookie</title><p>set</p>');
				return;
			}
			if (req.url === '/login') {
				res.setHeader('content-type', 'text/html');
				res.end('<title>Login</title><label>Password <input type="password"></label>');
				return;
			}
			if (req.url?.startsWith('/receipt')) {
				res.setHeader('content-type', 'application/pdf');
				if (req.url === '/receipt-file') {
					res.setHeader('content-disposition', 'attachment; filename="Rechnung 1.pdf"');
				}
				res.end(PDF);
				return;
			}
			if (req.url === '/account') {
				res.setHeader('content-type', 'text/html');
				res.end(`<title>Account</title>
					<a href="/receipt-file">Download</a>
					<a href="/receipt.pdf" target="_blank">View</a>`);
				return;
			}
			if (req.url === '/signals') {
				res.setHeader('content-type', 'text/html');
				res.end(`<title>Signals</title><p id="ua">${req.headers['user-agent']}</p><p id="js"></p>
					<script>document.querySelector('#js').textContent = 'webdriver:' + navigator.webdriver +
						' zone:' + Intl.DateTimeFormat().resolvedOptions().timeZone</script>`);
				return;
			}
			if (req.url === '/sw.js') {
				res.setHeader('content-type', 'text/javascript');
				res.end(`addEventListener('install', (e) => e.waitUntil(fetch('/from-worker')))`);
				return;
			}
			if (req.url === '/from-worker') workerRequests++;
			if (req.url === '/worker') {
				res.setHeader('content-type', 'text/html');
				res.end(`<title>Worker</title><p></p><script>
					navigator.serviceWorker.register('/sw.js').then(() => navigator.serviceWorker.ready)
						.then(() => (document.querySelector('p').textContent = 'worker ready'))</script>`);
				return;
			}
			if (req.url === '/whoami') {
				res.end(`<title>Who</title><p>cookie:${req.headers.cookie ?? 'none'}</p>`);
				return;
			}
			res.setHeader('content-type', 'text/html');
			res.end(`<!doctype html><title>Test shop</title>
				<h1>Welcome</h1>
				<label>Name <input id="name"></label>
				<button onclick="document.querySelector('h1').textContent='Hello ' + document.querySelector('#name').value">Greet</button>
				<a href="/whoami">Who am I</a>`);
		});
		await new Promise<void>((r) => site.listen(0, '127.0.0.1', r));
		base = `http://127.0.0.1:${(site.address() as net.AddressInfo).port}`;
	});

	afterAll(async () => {
		await sessions.closeAllBrowserSessions();
		await new Promise<void>((r) => site.close(() => r()));
		const fsp = await import('node:fs/promises');
		await fsp.rm('.test-workspaces-browser', { recursive: true, force: true });
	});

	it('opens, types, clicks and screenshots a page', { timeout: 60_000 }, async () => {
		getDb();
		const c = await connect('conv-live');
		const opened = await c.call('browser_open', { url: base });
		expect(textOf(opened)).toContain('heading "Welcome"');

		const found = await c.call('browser_find', { text: 'Name' });
		const inputRef = /textbox "Name" \[ref=(e\d+)\]/.exec(textOf(found))?.[1];
		expect(inputRef).toBeDefined();
		await c.call('browser_type', { ref: inputRef, text: 'Ada' });

		const snap = textOf(await c.call('browser_snapshot'));
		const buttonRef = /button "Greet" \[ref=(e\d+)\]/.exec(snap)?.[1];
		const clicked = await c.call('browser_click', { ref: buttonRef });
		expect(textOf(clicked)).toContain('heading "Hello Ada"');

		const shot = await c.call('browser_screenshot');
		expect(shot.content.some((p) => p.type === 'image')).toBe(true);
		const ids = shot.structuredContent?.attachmentIds as string[];
		expect(getAttachment(getDb(), ids[0])?.mime).toBe('image/jpeg');
		await c.close();
	});

	it('saves downloads and opened PDFs to the workspace', { timeout: 60_000 }, async () => {
		const fsp = await import('node:fs/promises');
		const dir = path.resolve('.test-workspaces-browser/conv-files');
		const c = await connect('conv-files', dir);
		const page = textOf(await c.call('browser_open', { url: `${base}/account` }));
		const refOf = (name: string) => new RegExp(`link "${name}" \\[ref=(e\\d+)\\]`).exec(page)?.[1];

		const clicked = await c.call('browser_click', { ref: refOf('Download') });
		expect(textOf(clicked)).toMatch(/^Downloaded downloads\/Rechnung_1\.pdf \(16 bytes\)/);
		expect(await fsp.readFile(`${dir}/downloads/Rechnung_1.pdf`, 'utf8')).toBe(PDF);

		// Opening the file's address directly: no error, and the first copy is kept.
		const opened = await c.call('browser_open', { url: `${base}/receipt-file` });
		expect(opened.isError).toBeFalsy();
		expect(textOf(opened)).toContain('downloads/Rechnung_1-2.pdf');
		await c.close();
	});

	it("shows pages no automation flag and the server's time zone", { timeout: 60_000 }, async () => {
		const c = await connect('conv-signals');
		const page = textOf(await c.call('browser_open', { url: `${base}/signals` }));
		expect(page).toContain('webdriver:false zone:');
		expect(page).toContain(`zone:${process.env.TZ ?? 'UTC'}`);
		await c.close();
	});

	it('sends service worker requests through the proxy too', { timeout: 60_000 }, async () => {
		const c = await connect('conv-worker');
		await c.call('browser_open', { url: `${base}/worker` });
		expect((await c.call('browser_wait', { text: 'worker ready' })).isError).toBeFalsy();
		expect(workerRequests).toBe(1);
		await c.close();
	});

	// Headless Chromium has no PDF viewer: it downloads PDFs by itself.
	it('saves a PDF opened in a new tab', { timeout: 60_000 }, async () => {
		const c = await connect('conv-pdf', path.resolve('.test-workspaces-browser/conv-pdf'));
		const page = textOf(await c.call('browser_open', { url: `${base}/account` }));
		const ref = /link "View" \[ref=(e\d+)\]/.exec(page)?.[1];
		const clicked = textOf(await c.call('browser_click', { ref }));
		const waited = textOf(await c.call('browser_wait', { seconds: 1 }));
		expect(clicked + waited).toContain('Downloaded downloads/receipt.pdf (16 bytes)');
		await c.close();
	});

	it('never shows password values in snapshots', { timeout: 60_000 }, async () => {
		const c = await connect('conv-login');
		await c.call('browser_open', { url: `${base}/login` });
		const [tab] = await sessions.describeTabs('conv-login', 'u1');
		// The user types the password themselves, in the preview.
		const pointers: string[] = [];
		const viewer = sessions.openBrowserViewer(
			'conv-login',
			'u1',
			tab.tabId,
			{ maxWidth: 800, maxHeight: 600 },
			{
				onFrame: () => viewer.ack(),
				onEvent: (e) => {
					if (e.type === 'pointer') pointers.push(e.phase);
				}
			}
		);
		const snap = textOf(await c.call('browser_snapshot'));
		const ref = /textbox "Password" \[ref=(e\d+)\]/.exec(snap)?.[1];
		await c.call('browser_click', { ref });
		// Whoever watches sees the mouse go there and click.
		expect(pointers).toEqual(['move', 'click']);
		await sessions.sendBrowserInput('conv-login', 'u1', viewer.id, [
			{ type: 'takeControl' },
			{ type: 'text', text: 'hunter2secret' },
			{ type: 'releaseControl' }
		]);
		viewer.close();
		for (const tool of ['browser_snapshot', 'browser_find']) {
			const out = textOf(await c.call(tool, tool === 'browser_find' ? { text: 'Password' } : {}));
			expect(out).toContain('Password');
			expect(out).not.toContain('hunter2secret');
		}
		await c.close();
	});

	it('blocks metadata addresses through the egress proxy', { timeout: 60_000 }, async () => {
		const c = await connect('conv-blocked');
		const r = await c.call('browser_open', { url: 'http://169.254.169.254/latest/meta-data/' });
		expect(r.isError).toBe(true);
		expect(textOf(r)).toMatch(/blocked/);
		// The browser server itself, even with private access on.
		const self = await c.call('browser_open', { url: LIVE_WS_URL!.replace(/^ws/, 'http') });
		expect(self.isError).toBe(true);
		expect(textOf(self)).toMatch(/blocked/);
		await c.close();
	});

	it(
		'keeps chats apart: cookies set in one are not sent from another',
		{ timeout: 60_000 },
		async () => {
			const a = await connect('conv-a');
			const b = await connect('conv-b');
			await a.call('browser_open', { url: `${base}/cookie` });
			expect(textOf(await a.call('browser_open', { url: `${base}/whoami` }))).toContain(
				'cookie:who=a'
			);
			expect(textOf(await b.call('browser_open', { url: `${base}/whoami` }))).toContain(
				'cookie:none'
			);
			await a.close();
			await b.close();
		}
	);

	it(
		'streams frames to a preview viewer and lets it take control',
		{ timeout: 60_000 },
		async () => {
			const c = await connect('conv-view');
			await c.call('browser_open', { url: base });
			const [tab] = await sessions.describeTabs('conv-view', 'u1');
			expect(tab.title).toBe('Test shop');

			const events: string[] = [];
			let frames = 0;
			const viewer = sessions.openBrowserViewer(
				'conv-view',
				'u1',
				tab.tabId,
				{ maxWidth: 1280, maxHeight: 800 },
				{
					onFrame: () => {
						frames++;
						viewer.ack();
					},
					onEvent: (e) => events.push(e.type === 'control' ? `control:${e.controller}` : e.type)
				}
			);
			await sessions.sendBrowserInput('conv-view', 'u1', viewer.id, [{ type: 'reload' }]);
			await vi.waitFor(() => expect(frames).toBeGreaterThan(0), { timeout: 10_000 });
			expect(events).toContain('ready');
			expect(events).toContain('viewport');

			await sessions.sendBrowserInput('conv-view', 'u1', viewer.id, [{ type: 'takeControl' }]);
			expect(events.at(-1)).toBe('control:you');
			const refused = await c.call('browser_snapshot');
			expect(textOf(refused)).toMatch(/taken control/);

			viewer.close();
			expect(textOf(await c.call('browser_snapshot'))).toContain('Welcome');
			await c.close();
		}
	);
});
