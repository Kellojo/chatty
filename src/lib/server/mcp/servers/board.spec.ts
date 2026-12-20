import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CallerContext } from '../types.js';

vi.resetModules();
process.env.DATABASE_PATH = ':memory:';
process.env.APP_SECRET = 'test-secret-test-secret';

const { createBoardServer } = await import('./board.js');
const { InMemoryTransport } = await import('@modelcontextprotocol/sdk/inMemory.js');
const { createMCPClient } = await import('@ai-sdk/mcp');
const { getDb, closeDb } = await import('../../db/index.js');
const { createConversation } = await import('../../db/repo/conversations.js');
const { ensureBoard, getItemHtml, hasBoard, listBoardItems } = await import('../../boards/repo.js');
const { revertTurns } = await import('../../boards/service.js');

let ctx: CallerContext;
let boardId: string;

beforeEach(() => {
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
	});
});
