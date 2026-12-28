import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CallerContext } from '../types.js';

// Workspace files come from the coding machine through T3; here, from these stand-ins.
const files = vi.hoisted(() => ({
	readWorkspaceHtml: vi.fn(),
	saveWorkspaceImage: vi.fn()
}));
vi.mock('../../t3/board-files.js', () => files);
// The headless browser: whether it is set up, and the shot it would take.
const shots = vi.hoisted(() => ({
	browser: false,
	screenshotBoard: vi.fn(),
	Unavailable: class extends Error {}
}));
vi.mock('../../browser/sessions.js', () => ({
	isBrowserConfigured: () => shots.browser,
	BrowserUnavailableError: shots.Unavailable
}));
// How tall pages turn out to be (null: they can't be measured).
const fit = vi.hoisted(() => ({ height: null as number | null, measure: vi.fn() }));
vi.mock('../../boards/page-fit.js', () => ({
	measurePageHeight: fit.measure,
	fitPageSpecs: async (specs: Array<{ type: string; h?: number }>) =>
		specs.map((s) =>
			s.type === 'html' && s.h === undefined && fit.height !== null ? { ...s, h: fit.height } : s
		)
}));
vi.mock('../../boards/screenshot.js', () => ({ screenshotBoard: shots.screenshotBoard }));

vi.resetModules();
process.env.DATABASE_PATH = ':memory:';
process.env.APP_SECRET = 'test-secret-test-secret';

const { createBoardServer } = await import('./board.js');
const { InMemoryTransport } = await import('@modelcontextprotocol/sdk/inMemory.js');
const { createMCPClient } = await import('@ai-sdk/mcp');
const { getDb, closeDb } = await import('../../db/index.js');
const { rememberToolImages } = await import('../../db/repo/tool-images.js');
const { setUserSetting } = await import('../../db/repo/user-settings.js');
const { createConversation } = await import('../../db/repo/conversations.js');
const { ensureBoard, getItemHtml, hasBoard, listBoardItems } = await import('../../boards/repo.js');
const { applyOps, revertTurns } = await import('../../boards/service.js');
const { CANVAS_WHEN } = await import('../../boards/prompt.js');
const { CodingTaskError } = await import('../../t3/tasks.js');

let ctx: CallerContext;
let boardId: string;

beforeEach(() => {
	fit.height = null;
	fit.measure.mockReset().mockImplementation(async () => fit.height);
	closeDb();
	const db = getDb();
	db.prepare(
		'INSERT INTO "user" (id, name, email, emailVerified, createdAt, updatedAt, role) VALUES (?, ?, ?, 0, 0, 0, ?)'
	).run('u1', 'A', 'a@example.com', 'user');
	const conv = createConversation(db, 'u1', { title: 'c' });
	boardId = ensureBoard(db, conv.id).id;
	ctx = {
		userId: 'u1',
		role: 'user',
		workspaceDir: null,
		documentsDir: '',
		conversationId: conv.id,
		messageId: 'msg-1'
	};
});

async function call(name: string, args: Record<string, unknown>, context = ctx) {
	const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
	const server = createBoardServer(context);
	await server.connect(serverTransport);
	const client = await createMCPClient({ transport: clientTransport, maxRetries: 0 });
	try {
		const tools = await client.tools();
		const tool = tools[name] as unknown as {
			execute: (input: unknown, opts: unknown) => Promise<unknown>;
		};
		const res = (await tool.execute(args, { toolCallId: 't1', messages: [] })) as {
			content?: Array<{ type: string; text?: string }>;
			isError?: boolean;
		};
		return { text: res.content?.[0]?.text ?? '', isError: res.isError === true };
	} finally {
		await client.close();
		await server.close();
	}
}

const items = () => listBoardItems(getDb(), boardId);
const byId = (id: string) => items().find((i) => i.id === id);

describe('board MCP server', () => {
	it('names every tool canvas_* and says whose canvas it is', async () => {
		const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
		const server = createBoardServer(ctx);
		await server.connect(serverTransport);
		const client = await createMCPClient({ transport: clientTransport, maxRetries: 0 });
		const tools = await client.tools();
		await client.close();
		await server.close();
		expect(Object.keys(tools).sort()).toEqual([
			'canvas_add_items',
			'canvas_arrange',
			'canvas_delete_items',
			'canvas_get_board',
			'canvas_set_html',
			'canvas_update_items'
		]);
		for (const t of Object.values(tools))
			expect(String(t.description)).toMatch(/^This conversation's canvas:/);
	});

	it('warns about images the canvas will hold back, on add and on a new src', async () => {
		rememberToolImages(getDb(), 'u1', ['https://cdn.example/found.png']);
		setUserSetting(getDb(), 'u1', 'trustedImageHosts', ['trusted.example']);
		const res = await call('canvas_add_items', {
			items: [
				{ id: 'found', type: 'image', src: 'https://cdn.example/found.png' },
				{ id: 'ok', type: 'image', src: 'https://trusted.example/a.png' },
				{ id: 'guess', type: 'image', src: 'https://cdn.example/guess.png' }
			]
		});
		expect(res.isError).toBe(false);
		expect(res.text).toContain('warning: blocked, so the user sees a placeholder: guess.');

		const moved = await call('canvas_update_items', { patches: [{ id: 'guess', x: 900 }] });
		expect(moved.text).not.toContain('warning');
		const changed = await call('canvas_update_items', {
			patches: [{ id: 'ok', src: 'https://other.example/a.png' }]
		});
		expect(changed.text).toContain('placeholder: ok.');
		const fixed = await call('canvas_update_items', {
			patches: [{ id: 'guess', src: 'https://cdn.example/found.png' }]
		});
		expect(fixed.text).not.toContain('warning');
	});

	it('refuses without a canvas', async () => {
		const res = await call('canvas_get_board', {}, { ...ctx, conversationId: 'other' });
		expect(res).toEqual({ text: 'error: this conversation has no canvas', isError: true });
	});

	it('adds, describes, updates, arranges and deletes items as the AI turn', async () => {
		const added = await call('canvas_add_items', {
			items: [
				{ id: 'days', type: 'frame', title: 'Days' },
				{ type: 'note', text: 'Pack sunscreen', color: 'green' },
				{ type: 'note', text: 'Day 1: Lisbon', parent: 'days' },
				{ type: 'note', text: 'Day 2: Sintra', parent: 'days' }
			]
		});
		expect(added.isError).toBe(false);
		expect(added.text).toMatch(/^added 4 items:\ndays frame "Days" @/);
		expect(added.text).toContain('n1 note green "Pack sunscreen"');
		expect(items()).toHaveLength(4);
		expect(byId('n2')).toMatchObject({ parentId: 'days', createdBy: 'ai', aiTurnId: 'msg-1' });

		const board = await call('canvas_get_board', {});
		expect(board.text).toMatch(
			/^Canvas: 4 items \(version 1\)\ndays frame "Days" @.* — 2 items · AI\n {2}n2 note/
		);
		const frame = await call('canvas_get_board', { frame: 'days' });
		expect(frame.text.split('\n')).toHaveLength(4);

		const moved = await call('canvas_update_items', {
			patches: [{ id: 'n1', x: 5000, y: 5000, text: 'Pack sunscreen + hat', color: 'pink' }]
		});
		expect(moved.text).toContain('n1 note pink "Pack sunscreen + hat" @5000,5000');
		const badField = await call('canvas_update_items', {
			patches: [{ id: 'days', color: 'pink' }]
		});
		expect(badField).toEqual({ text: 'error: days: a frame has no "color"', isError: true });

		const arranged = await call('canvas_arrange', { frame: 'days', layout: 'column' });
		expect(arranged.isError).toBe(false);
		const [a, b] = [byId('n2')!, byId('n3')!];
		expect(a.x).toBe(b.x);
		expect(b.y).toBe(a.y + a.h + 24);

		const del = await call('canvas_delete_items', { ids: ['days', 'n2'], with_children: true });
		expect(del.text).toMatch(/^deleted 3 items/);
		expect(items().map((i) => i.id)).toEqual(['n1']);

		// All of it was one turn: undoing it empties the board.
		revertTurns(getDb(), 'u1', boardId, ['msg-1']);
		expect(items()).toHaveLength(0);
	});

	it('creates html pages and adds versions', async () => {
		const created = await call('canvas_set_html', {
			title: 'Checkout',
			html: '<!doctype html><p>v1</p>',
			summary: 'first try',
			w: 1280,
			h: 800
		});
		expect(created.text).toMatch(
			/^created page page1:\npage1 html "Checkout" @\S+ 1280x800 · v1 of 1: first try · AI/
		);
		const next = await call('canvas_set_html', {
			id: 'page1',
			html: '<!doctype html><p>v2</p>',
			summary: 'tighter',
			title: 'Checkout B'
		});
		expect(next.text).toContain('page1 html "Checkout B"');
		expect(next.text).toContain('v2 of 2: tighter');
		expect(getItemHtml(getDb(), boardId, 'page1')!.content).toContain('v2');

		const src = await call('canvas_get_board', { include_html: true });
		expect(src.text).toContain('--- page1 v2 ---\n<!doctype html><p>v2</p>');

		expect(await call('canvas_set_html', { id: 'nope', html: 'x' })).toMatchObject({
			isError: true,
			text: expect.stringContaining('leave out id')
		});
		const big = await call('canvas_set_html', { html: 'x'.repeat(513 * 1024) });
		expect(big.isError).toBe(true);
		expect(big.text).toContain('at most 512 KB');
	});

	it('sizes pages by the page itself, with the title bar and border on top', async () => {
		await call('canvas_set_html', { html: '<p>x</p>', w: 390, h: 844 });
		expect(byId('page1')).toMatchObject({ w: 392, h: 880 });
		const res = await call('canvas_update_items', { patches: [{ id: 'page1', h: 700 }] });
		expect(res.text).toMatch(/ 390x700 /);
		expect(byId('page1')).toMatchObject({ w: 392, h: 736 });
	});

	it('fits pages to their content, and makes room when a new version is taller', async () => {
		fit.height = 900;
		await call('canvas_add_items', {
			items: [
				{ id: 'f', type: 'frame' },
				{ id: 'p', type: 'html', html: '<p>x</p>', parent: 'f' }
			]
		});
		expect(byId('p')!.h).toBe(936);
		const p = byId('p')!;
		await call('canvas_add_items', {
			items: [{ id: 'n', type: 'note', x: p.x, y: p.y + p.h + 24, parent: 'f' }]
		});
		const [note, frame] = [byId('n')!, byId('f')!];

		fit.height = 1200;
		await call('canvas_set_html', { id: 'p', html: '<p>more</p>' });
		expect(fit.measure).toHaveBeenLastCalledWith('<p>more</p>', 390, 900);
		expect(byId('p')!.h).toBe(1236);
		expect(byId('n')!.y).toBe(note.y + 300);
		expect(byId('f')!.h).toBe(frame.h + 300);

		// Never shorter, and an explicit height isn't second-guessed.
		fit.height = 500;
		await call('canvas_set_html', { id: 'p', html: '<p>less</p>' });
		expect(byId('p')!.h).toBe(1236);
		fit.measure.mockClear();
		await call('canvas_set_html', { id: 'p', html: '<p>set</p>', h: 600 });
		expect(byId('p')!.h).toBe(636);
		expect(fit.measure).not.toHaveBeenCalled();
	});

	it('keeps the size the user gave a page', async () => {
		await call('canvas_set_html', { html: '<p>x</p>' });
		const user = { kind: 'user' } as const;
		applyOps(getDb(), 'u1', boardId, [{ op: 'update', id: 'page1', x: 5 }], user);
		fit.height = 1000;
		await call('canvas_set_html', { id: 'page1', html: '<p>2</p>' });
		expect(byId('page1')!.h).toBe(1036);
		applyOps(getDb(), 'u1', boardId, [{ op: 'update', id: 'page1', h: 400 }], user);
		await call('canvas_set_html', { id: 'page1', html: '<p>3</p>' });
		expect(byId('page1')!.h).toBe(400);
	});

	it('reports invalid input as tool errors and writes nothing', async () => {
		const res = await call('canvas_add_items', {
			items: [{ type: 'note' }, { type: 'note', parent: 'missing' }]
		});
		expect(res).toEqual({ text: 'error: frame missing does not exist', isError: true });
		expect(items()).toHaveLength(0);
		const dup = await call('canvas_add_items', {
			items: [
				{ id: 'a', type: 'note' },
				{ id: 'a', type: 'note' }
			]
		});
		expect(dup.text).toBe('error: id a is already used');
	});

	it('refuses to write once the turn was aborted', async () => {
		const ctrl = new AbortController();
		ctrl.abort();
		const res = await call(
			'canvas_add_items',
			{ items: [{ type: 'note' }] },
			{ ...ctx, signal: ctrl.signal }
		);
		expect(res).toEqual({ text: 'error: turn superseded', isError: true });
		expect(items()).toHaveLength(0);
	});
});

describe('board MCP server through the gateway (coding agents)', () => {
	const gateway = (): CallerContext => ({ ...ctx, conversationId: null, messageId: null });

	it('works on the canvas named by conversation_id, as an AI change', async () => {
		const conversationId = ctx.conversationId!;
		const res = await call(
			'canvas_add_items',
			{ conversation_id: conversationId, items: [{ type: 'note', text: 'From the coding agent' }] },
			gateway()
		);
		expect(res.isError).toBe(false);
		const [note] = items();
		expect(note.props.text).toBe('From the coding agent');
		expect(note.createdBy).toBe('ai');
		const board = await call('canvas_get_board', { conversation_id: conversationId }, gateway());
		expect(board.text).toContain('From the coding agent');
	});

	it("refuses another user's chat and an unknown id", async () => {
		const db = getDb();
		db.prepare(
			'INSERT INTO "user" (id, name, email, emailVerified, createdAt, updatedAt, role) VALUES (?, ?, ?, 0, 0, 0, ?)'
		).run('u2', 'B', 'b@example.com', 'user');
		const theirs = createConversation(db, 'u2', { title: 'theirs' }).id;
		ensureBoard(db, theirs);
		for (const id of [theirs, 'latest']) {
			const res = await call('canvas_get_board', { conversation_id: id }, gateway());
			expect(res.isError).toBe(true);
			expect(res.text).toContain(`conversation ${id} is not one of your chats`);
		}
	});

	it("creates the canvas of an own chat on first use, so the user needn't open it", async () => {
		const db = getDb();
		const plain = createConversation(db, 'u1', { title: 'no canvas yet' }).id;
		expect(hasBoard(db, plain)).toBe(false);
		const res = await call(
			'canvas_add_items',
			{ conversation_id: plain, items: [{ type: 'note', text: 'First note' }] },
			gateway()
		);
		expect(res.isError).toBe(false);
		expect(hasBoard(db, plain)).toBe(true);
		const board = await call('canvas_get_board', { conversation_id: plain }, gateway());
		expect(board.text).toContain('First note');
	});

	it('says whose canvas it is in every description', async () => {
		const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
		const server = createBoardServer(gateway());
		await server.connect(serverTransport);
		const client = await createMCPClient({ transport: clientTransport, maxRetries: 0 });
		const tools = await client.tools();
		await client.close();
		await server.close();
		for (const t of Object.values(tools))
			expect(String(t.description)).toMatch(/^A Chatty chat's canvas, named by conversation_id:/);
		// The tools that add to a canvas say when one is worth it.
		for (const name of ['canvas_add_items', 'canvas_set_html'])
			expect(String(tools[name].description)).toContain(CANVAS_WHEN);
	});
	describe('workspace files by path', () => {
		beforeEach(() => {
			files.readWorkspaceHtml.mockReset();
			files.saveWorkspaceImage.mockReset();
		});

		it('creates a page, and a new version, from a file instead of its contents', async () => {
			const conversationId = ctx.conversationId!;
			files.readWorkspaceHtml.mockResolvedValueOnce('<h1>From disk</h1>');
			const created = await call(
				'canvas_set_html',
				{ conversation_id: conversationId, path: 'mock/home.html', title: 'Home' },
				gateway()
			);
			expect(created.isError).toBe(false);
			expect(files.readWorkspaceHtml).toHaveBeenCalledWith(
				expect.anything(),
				'u1',
				conversationId,
				'mock/home.html'
			);
			const [page] = items();
			expect(getItemHtml(getDb(), boardId, page.id)?.content).toBe('<h1>From disk</h1>');

			files.readWorkspaceHtml.mockResolvedValueOnce('<h1>v2</h1>');
			const next = await call(
				'canvas_set_html',
				{ conversation_id: conversationId, id: page.id, path: 'mock/home.html' },
				gateway()
			);
			expect(next.isError).toBe(false);
			expect(getItemHtml(getDb(), boardId, page.id)).toMatchObject({
				n: 2,
				content: '<h1>v2</h1>'
			});
		});

		it('adds html and image items from files, the image titled by its file name', async () => {
			const conversationId = ctx.conversationId!;
			files.readWorkspaceHtml.mockResolvedValueOnce('<p>card</p>');
			files.saveWorkspaceImage.mockResolvedValueOnce({ attachmentId: 'att-1', name: 'logo.png' });
			const res = await call(
				'canvas_add_items',
				{
					conversation_id: conversationId,
					items: [
						{ id: 'card', type: 'html', path: 'out/card.html' },
						{ id: 'logo', type: 'image', path: 'assets/logo.png' }
					]
				},
				gateway()
			);
			expect(res.isError).toBe(false);
			expect(getItemHtml(getDb(), boardId, 'card')?.content).toBe('<p>card</p>');
			expect(byId('logo')?.props).toMatchObject({ attachmentId: 'att-1', title: 'logo.png' });
		});

		it('changes nothing when a file cannot be read, and says why', async () => {
			const conversationId = ctx.conversationId!;
			files.saveWorkspaceImage.mockRejectedValueOnce(
				new CodingTaskError(404, "../secret.png is not inside the task's workspace")
			);
			const res = await call(
				'canvas_add_items',
				{
					conversation_id: conversationId,
					items: [
						{ type: 'note', text: 'kept back' },
						{ id: 'img', type: 'image', path: '../secret.png' }
					]
				},
				gateway()
			);
			expect(res.isError).toBe(true);
			expect(res.text).toContain("img: ../secret.png is not inside the task's workspace");
			expect(items()).toEqual([]);
		});

		it('refuses path with html, and on items that are not pages or images', async () => {
			const conversationId = ctx.conversationId!;
			const both = await call(
				'canvas_set_html',
				{ conversation_id: conversationId, path: 'a.html', html: '<p>x</p>' },
				gateway()
			);
			expect(both.text).toContain('give html or path, not both');
			const neither = await call('canvas_set_html', { conversation_id: conversationId }, gateway());
			expect(neither.isError).toBe(true);
			const note = await call(
				'canvas_add_items',
				{ conversation_id: conversationId, items: [{ type: 'note', path: 'a.md' }] },
				gateway()
			);
			expect(note.text).toContain('path is only for html and image items');
			expect(files.readWorkspaceHtml).not.toHaveBeenCalled();
		});
	});
});

describe('board MCP server in a chat turn', () => {
	it('has no path field: a chat has no workspace', async () => {
		const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
		const server = createBoardServer(ctx);
		await server.connect(serverTransport);
		const client = await createMCPClient({ transport: clientTransport, maxRetries: 0 });
		const defs = await client.listTools();
		await client.close();
		await server.close();
		const setHtml = defs.tools.find((t) => t.name === 'canvas_set_html')!;
		expect(Object.keys(setHtml.inputSchema.properties ?? {})).not.toContain('path');
		expect(setHtml.inputSchema.required).toContain('html');
	});
});

describe('canvas_screenshot', () => {
	const gateway = (): CallerContext => ({ ...ctx, conversationId: null, messageId: null });

	beforeEach(() => {
		shots.browser = true;
		shots.screenshotBoard.mockReset();
	});

	async function toolNames(context: CallerContext) {
		const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
		const server = createBoardServer(context);
		await server.connect(serverTransport);
		const client = await createMCPClient({ transport: clientTransport, maxRetries: 0 });
		const defs = await client.listTools();
		await client.close();
		await server.close();
		return defs.tools.map((t) => t.name);
	}

	it('is offered only when the browser is set up', async () => {
		expect(await toolNames(ctx)).toContain('canvas_screenshot');
		shots.browser = false;
		expect(await toolNames(ctx)).not.toContain('canvas_screenshot');
	});

	it('returns the picture with a caption, passing what to shoot', async () => {
		shots.screenshotBoard.mockResolvedValueOnce({
			jpeg: Buffer.from('jpeg-bytes'),
			width: 390,
			height: 1200,
			caption: 'p1 "Home" v2, 390×1200 px, dark'
		});
		const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
		const server = createBoardServer(gateway());
		await server.connect(serverTransport);
		const client = await createMCPClient({ transport: clientTransport, maxRetries: 0 });
		const tools = await client.tools();
		const res = (await (
			tools.canvas_screenshot as unknown as {
				execute: (input: unknown, opts: unknown) => Promise<unknown>;
			}
		).execute(
			{
				conversation_id: ctx.conversationId,
				id: 'p1',
				version: 2,
				full_page: true,
				theme: 'dark'
			},
			{ toolCallId: 't1', messages: [] }
		)) as { content: Array<{ type: string; text?: string; data?: string; mimeType?: string }> };
		await client.close();
		await server.close();
		expect(shots.screenshotBoard).toHaveBeenCalledWith(
			expect.anything(),
			expect.objectContaining({ id: boardId }),
			{ userId: 'u1', target: 'p1', version: 2, fullPage: true, theme: 'dark' }
		);
		expect(res.content[0].text).toBe('Screenshot of p1 "Home" v2, 390×1200 px, dark.');
		expect(res.content[1]).toEqual({
			type: 'image',
			data: Buffer.from('jpeg-bytes').toString('base64'),
			mimeType: 'image/jpeg'
		});
	});

	it('says why when there is no picture', async () => {
		shots.screenshotBoard.mockRejectedValueOnce(
			new shots.Unavailable('could not reach the browser')
		);
		const res = await call('canvas_screenshot', {});
		expect(res.isError).toBe(true);
		expect(res.text).toContain("can't take a screenshot: could not reach the browser");
	});
});
