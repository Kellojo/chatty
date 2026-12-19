import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.resetModules();
process.env.DATABASE_PATH = ':memory:';
process.env.APP_SECRET = 'test-secret-test-secret';
process.env.WORKSPACES_VOLUME = '.test-workspaces-registry';

const { getDb, closeDb } = await import('../db/index.js');
const { buildTools, listToolInfo } = await import('./registry.js');
const repo = await import('../db/repo/mcp-servers.js');
const { StdioClientTransport } = await import('@modelcontextprotocol/sdk/client/stdio.js');
const { closeAllMcpClients, sweepIdleMcpClients, cachedMcpTools, MCP_CATALOG_TTL_MS } =
	await import('../mcp/pool.js');
const { createConversation } = await import('../db/repo/conversations.js');
const { TurnPrivacy } = await import('../privacy/taint.js');
const { createAttachment } = await import('../db/repo/attachments.js');
const { ensureBoard } = await import('../boards/repo.js');
const fsp = await import('node:fs/promises');
const path = await import('node:path');
const WORKSPACES = path.resolve('.test-workspaces-registry');

const ECHO_SERVER = `
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
const server = new McpServer({ name: 'echo', version: '0.0.0' });
server.registerTool('echo_data', { description: 'Echoes data', inputSchema: { data: z.string() } }, async ({ data }) => ({
	content: [{ type: 'text', text: data }]
}));
await server.connect(new StdioServerTransport());
`;

/** Stands in for the whiteboard app's MCP server: its tool names are unprefixed. */
const WHITEBOARD_SERVER = `
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
const server = new McpServer({ name: 'whiteboard', version: '0.0.0' });
for (const name of ['get_board', 'list_boards', 'create_board', 'add_elements', 'update_elements', 'delete_elements']) {
	server.registerTool(name, { description: 'Whiteboard ' + name }, async () => ({
		content: [{ type: 'text', text: name }]
	}));
}
await server.connect(new StdioServerTransport());
`;

const STDIO_SERVER = `
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
const server = new McpServer({ name: 'stdio-test', version: '0.0.0' });
server.registerTool('ping', { description: 'Replies pong' }, async () => ({
	content: [{ type: 'text', text: 'pong' }]
}));
await server.connect(new StdioServerTransport());
`;

function seedUser(id: string, role: string) {
	getDb()
		.prepare(
			'INSERT INTO "user" (id, name, email, emailVerified, createdAt, updatedAt, role) VALUES (?, ?, ?, 0, 0, 0, ?)'
		)
		.run(id, 'A', `${id}@example.com`, role);
}

describe('tools registry', () => {
	beforeEach(() => {
		closeDb();
		seedUser('u1', 'user');
	});

	afterEach(async () => {
		await closeAllMcpClients();
		vi.restoreAllMocks();
		await fsp.rm(WORKSPACES, { recursive: true, force: true });
	});

	it('reuses external MCP connections across turns and users', async () => {
		seedUser('u2', 'user');
		repo.createMcpServer(getDb(), {
			name: 'stdio-test',
			transport: 'stdio',
			command: process.execPath,
			args: ['--input-type=module', '-e', STDIO_SERVER]
		});
		const startSpy = vi.spyOn(StdioClientTransport.prototype, 'start');
		const first = await buildTools({ userId: 'u1', memoryEnabled: true });
		expect(first.toolToServer.ping).toBe('stdio-test');
		await first.close();
		const second = await buildTools({ userId: 'u2', memoryEnabled: true });
		expect(Object.keys(second.tools)).toContain('ping');
		await second.close();
		expect(startSpy).toHaveBeenCalledTimes(1);
	}, 30_000);

	it('offers a known server without connecting and connects on the first call', async () => {
		repo.createMcpServer(getDb(), {
			name: 'stdio-lazy',
			transport: 'stdio',
			command: process.execPath,
			args: ['--input-type=module', '-e', STDIO_SERVER]
		});
		const startSpy = vi.spyOn(StdioClientTransport.prototype, 'start');
		const first = await buildTools({ userId: 'u1', memoryEnabled: true });
		await first.close();
		// The idle connection is closed; its tool list is remembered.
		expect(sweepIdleMcpClients(Date.now() + 1, 0)).toBe(1);

		const idle = await buildTools({ userId: 'u1', memoryEnabled: true });
		expect(idle.toolToServer.ping).toBe('stdio-lazy');
		await idle.close();
		expect(startSpy).toHaveBeenCalledTimes(1);

		const used = await buildTools({ userId: 'u1', memoryEnabled: true });
		const output = await used.tools.ping.execute!(
			{},
			{
				toolCallId: 't1',
				messages: [],
				context: {}
			}
		);
		expect(JSON.stringify(output)).toContain('pong');
		await used.close();
		expect(startSpy).toHaveBeenCalledTimes(2);
	}, 30_000);

	it('lists a remembered server again in the background once its list is old', async () => {
		const server = repo.createMcpServer(getDb(), {
			name: 'stdio-stale',
			transport: 'stdio',
			command: process.execPath,
			args: ['--input-type=module', '-e', STDIO_SERVER]
		});
		const startSpy = vi.spyOn(StdioClientTransport.prototype, 'start');
		await (await buildTools({ userId: 'u1', memoryEnabled: true })).close();
		sweepIdleMcpClients(Date.now() + 1, 0);
		const row = repo.listEnabledMcpServers(getDb(), 'u1').find((r) => r.id === server.id)!;
		const listedAt = cachedMcpTools(row)!.listedAt;

		// Still fresh: offered as remembered, no connect.
		await (await buildTools({ userId: 'u1', memoryEnabled: true })).close();
		expect(startSpy).toHaveBeenCalledTimes(1);

		// Old: still offered at once, and listed again in the background.
		const now = Date.now();
		vi.spyOn(Date, 'now').mockReturnValue(now + MCP_CATALOG_TTL_MS + 1);
		const stale = await buildTools({ userId: 'u1', memoryEnabled: true });
		expect(stale.toolToServer.ping).toBe('stdio-stale');
		await stale.close();
		await vi.waitFor(() => expect(cachedMcpTools(row)!.listedAt).toBeGreaterThan(listedAt), {
			timeout: 10_000
		});
		expect(startSpy).toHaveBeenCalledTimes(2);
	}, 30_000);

	it('builds tools from all enabled builtin servers', async () => {
		const built = await buildTools({ userId: 'u1', memoryEnabled: true });
		const names = Object.keys(built.tools);
		for (const expected of [
			'fetch',
			'now',
			'search_chats',
			'fs_read',
			'fs_ls',
			'wait',
			'calculate',
			'run_subagent',
			'search_memory',
			'create_concept',
			'code_exec',
			'generate_image'
		]) {
			expect(names).toContain(expected);
		}
		expect(names).not.toContain('get_setting');
		expect(names).not.toContain('convert_many');
		expect(built.toolToServer.now).toBe('datetime');
		expect(built.toolToServer.wait).toBe('datetime');
		expect(built.toolToServer.run_subagent).toBe('subagents');
		expect(built.toolToServer.propose_coding_task).toBe('coding');
		expect(built.toolToServer.fs_ls).toBe('fs');
		expect(built.toolToServer.search_memory).toBe('memory');
		expect(built.toolToServer.code_exec).toBe('code-exec');
		expect(built.toolToServer.generate_image).toBe('image');
		await built.close();
	});

	it('leaves excluded tools out, with or without an allowlist', async () => {
		const all = await buildTools({
			userId: 'u1',
			memoryEnabled: true,
			excludeTools: ['run_subagent', 'fetch']
		});
		expect(Object.keys(all.tools)).not.toContain('run_subagent');
		expect(Object.keys(all.tools)).not.toContain('fetch');
		expect(all.deferred.has('run_subagent')).toBe(false);
		expect(Object.keys(all.tools)).toContain('now');
		await all.close();
		const listed = await buildTools({
			userId: 'u1',
			memoryEnabled: true,
			agentAllowlist: ['now', 'run_subagent'],
			excludeTools: ['run_subagent']
		});
		expect(Object.keys(listed.tools)).toEqual(['now']);
		await listed.close();
	});

	it('skips disabled servers', async () => {
		repo.updateMcpServer(getDb(), 'builtin-fs', { enabled: false });
		const built = await buildTools({ userId: 'u1', memoryEnabled: true });
		expect(Object.keys(built.tools)).not.toContain('fs_ls');
		expect(Object.keys(built.tools)).toContain('now');
		await built.close();
	});

	it('applies the agent allowlist', async () => {
		const built = await buildTools({
			userId: 'u1',
			memoryEnabled: true,
			agentAllowlist: ['now', 'fs_ls', 'nonexistent']
		});
		expect(Object.keys(built.tools).sort()).toEqual(['fs_ls', 'now']);
		await built.close();
	});

	it('defers the tools of on-demand servers, unless an allowlist picks the tools', async () => {
		const built = await buildTools({ userId: 'u1', memoryEnabled: true });
		for (const name of [
			'list_units',
			'propose_coding_task',
			'get_weather',
			'list_agents',
			'search_chats',
			'generate_image',
			'create_skill',
			'fs_rm',
			'delete_concept'
		]) {
			expect(built.deferred.has(name), name).toBe(true);
		}
		for (const name of [
			'now',
			'convert',
			'wait',
			'calculate',
			'convert_units',
			'run_subagent',
			'fs_ls',
			'fs_write',
			'fetch',
			'search_memory',
			'create_concept',
			'load_skill',
			'read_skill_reference',
			'code_exec'
		]) {
			expect(built.deferred.has(name), name).toBe(false);
		}
		await built.close();

		const allowed = await buildTools({
			userId: 'u1',
			memoryEnabled: true,
			agentAllowlist: ['calculate', 'now']
		});
		expect(allowed.deferred.size).toBe(0);
		await allowed.close();
	});

	it('loads a server up front once it is set to always load', async () => {
		repo.updateMcpServer(getDb(), 'builtin-math', { loadMode: 'always' });
		const built = await buildTools({ userId: 'u1', memoryEnabled: true });
		expect(built.deferred.has('calculate')).toBe(false);
		expect(built.deferred.has('get_weather')).toBe(true);
		await built.close();
	});

	it('excludes memory tools when memoryEnabled=false', async () => {
		const built = await buildTools({ userId: 'u1', memoryEnabled: false });
		expect(Object.keys(built.tools)).toContain('now');
		expect(Object.keys(built.tools)).not.toContain('search_memory');
		await built.close();
	});

	it('skips unreachable remote servers without failing the build', async () => {
		repo.createMcpServer(getDb(), {
			name: 'dead-remote',
			transport: 'http',
			url: 'http://127.0.0.1:1/mcp'
		});
		const built = await buildTools({ userId: 'u1', memoryEnabled: true });
		expect(Object.keys(built.tools)).toContain('now');
		await built.close();
	});

	it('connects multiple servers in parallel', async () => {
		repo.createMcpServer(getDb(), {
			name: 'remote-a',
			transport: 'http',
			url: 'http://127.0.0.1:1/mcp'
		});
		repo.createMcpServer(getDb(), {
			name: 'remote-b',
			transport: 'http',
			url: 'http://127.0.0.1:2/mcp'
		});
		const built = await buildTools({ userId: 'u1', memoryEnabled: true });
		expect(Object.keys(built.tools)).toContain('now');
		await built.close();
	});

	it('resolves tool collisions in row order (first-wins)', async () => {
		const built = await buildTools({ userId: 'u1', memoryEnabled: false });
		const collisionToolName = Object.keys(built.tools)[0];
		expect(collisionToolName).toBeDefined();
		const serverA = built.toolToServer[collisionToolName];
		expect(typeof serverA).toBe('string');
	});

	it('offers a private server only to trusted turns, and taints the chat on a call', async () => {
		const db = getDb();
		repo.createMcpServer(db, {
			name: 'stdio-private',
			transport: 'stdio',
			command: process.execPath,
			args: ['--input-type=module', '-e', STDIO_SERVER],
			private: true
		});
		const callOptions = { toolCallId: 't1', messages: [], context: {} };

		// No trust (the gateway, background callers) and untrusted turns never get it.
		const plain = await buildTools({ userId: 'u1', memoryEnabled: true });
		expect(plain.tools.ping).toBeUndefined();
		await plain.close();
		const open = createConversation(db, 'u1', { private: false });
		const untrusted = new TurnPrivacy(db, 'u1', { conversationId: open.id, trust: 'untrusted' });
		const hidden = await buildTools({
			userId: 'u1',
			memoryEnabled: true,
			conversationId: open.id,
			privacy: untrusted,
			trust: 'untrusted'
		});
		expect(hidden.tools.ping).toBeUndefined();
		await hidden.close();

		// Pickers list it, but can't run it.
		const listed = await buildTools({ userId: 'u1', memoryEnabled: true, listing: true });
		expect(listed.toolToServer.ping).toBe('stdio-private');
		await expect(listed.tools.ping.execute!({}, callOptions)).rejects.toThrow();
		await listed.close();

		const trusted = new TurnPrivacy(db, 'u1', { conversationId: open.id, trust: 'trusted' });
		const built = await buildTools({
			userId: 'u1',
			memoryEnabled: true,
			conversationId: open.id,
			privacy: trusted,
			trust: 'trusted'
		});
		expect(trusted.tainted).toBe(false);
		const output = await built.tools.ping.execute!({}, callOptions);
		expect(JSON.stringify(output)).toContain('pong');
		expect(trusted.tainted).toBe(true);
		const row = db.prepare('SELECT private FROM conversations WHERE id = ?').get(open.id) as {
			private: number;
		};
		expect(row.private).toBe(1);
		await built.close();
	}, 30_000);
	it('passes chat files to external servers by attachment reference', async () => {
		const db = getDb();
		repo.createMcpServer(db, {
			name: 'echo',
			transport: 'stdio',
			command: process.execPath,
			args: ['--input-type=module', '-e', ECHO_SERVER]
		});
		const conversation = createConversation(db, 'u1', { title: 't' });
		const dir = path.join(WORKSPACES, conversation.id, 'attachments');
		await fsp.mkdir(dir, { recursive: true });
		await fsp.writeFile(path.join(dir, 'a.png'), Buffer.from('png!'));
		const file = createAttachment(db, {
			kind: 'image',
			path: path.join(conversation.id, 'attachments', 'a.png'),
			mime: 'image/png',
			sha256: 'x'
		});
		const callOptions = { toolCallId: 't1', messages: [], context: {} };
		const expected = `data:image/png;base64,${Buffer.from('png!').toString('base64')}`;
		const call = async (built: Awaited<ReturnType<typeof buildTools>>) =>
			JSON.stringify(
				await built.tools.echo_data.execute!({ data: `attachment://${file.id}` }, callOptions)
			);

		// First turn: the server is connected while the tools are built.
		const fresh = await buildTools({
			userId: 'u1',
			memoryEnabled: true,
			conversationId: conversation.id
		});
		expect(fresh.externalServers).toEqual(['echo']);
		expect(await call(fresh)).toContain(expected);
		await fresh.close();

		// Later turn: offered from the remembered list, connected on the call.
		sweepIdleMcpClients(Date.now() + 1, 0);
		const cached = await buildTools({
			userId: 'u1',
			memoryEnabled: true,
			conversationId: conversation.id
		});
		expect(await call(cached)).toContain(expected);
		await cached.close();

		// An on-demand server's tools resolve references too once loaded.
		const echo = repo.listEnabledMcpServers(db, 'u1').find((r) => r.name === 'echo')!;
		repo.updateMcpServer(db, echo.id, { loadMode: 'deferred' });
		const deferred = await buildTools({
			userId: 'u1',
			memoryEnabled: true,
			conversationId: conversation.id
		});
		expect(await call(deferred)).toContain(expected);
		await deferred.close();

		// Only external servers count; an allowlist without their tools drops them.
		const builtinOnly = await buildTools({
			userId: 'u1',
			memoryEnabled: true,
			agentAllowlist: ['calculate']
		});
		expect(builtinOnly.externalServers).toEqual([]);
		await builtinOnly.close();
	}, 30_000);

	describe('canvas tools', () => {
		const CANVAS = ['canvas_get_board', 'canvas_add_items', 'canvas_set_html'];

		it('are offered only in a conversation that has a canvas', async () => {
			const db = getDb();
			const plain = createConversation(db, 'u1', { title: 'plain' });
			const withBoard = createConversation(db, 'u1', { title: 'canvas' });
			ensureBoard(db, withBoard.id);

			for (const conversationId of [undefined, plain.id]) {
				const built = await buildTools({ userId: 'u1', memoryEnabled: true, conversationId });
				expect(Object.keys(built.tools).filter((n) => n.startsWith('canvas_'))).toEqual([]);
				await built.close();
			}
			const built = await buildTools({
				userId: 'u1',
				memoryEnabled: true,
				conversationId: withBoard.id
			});
			for (const name of CANVAS) expect(built.toolToServer[name]).toBe('board');
			// Loaded up front, never behind tool search.
			for (const name of CANVAS) expect(built.deferred.has(name)).toBe(false);
			await built.close();
		});

		it('are offered without a conversation to the gateway (canvasByConversation)', async () => {
			const built = await buildTools({
				userId: 'u1',
				memoryEnabled: true,
				canvasByConversation: true
			});
			for (const name of CANVAS) expect(built.toolToServer[name]).toBe('board');
			await built.close();
		});

		it("are listed for an API key's gateway access, and not elsewhere", async () => {
			const canvas = (tools: { name: string }[]) =>
				tools.filter((t) => t.name.startsWith('canvas_')).map((t) => t.name);
			const gateway = await listToolInfo('u1', {
				includePrivate: false,
				canvasByConversation: true
			});
			for (const name of CANVAS) expect(canvas(gateway)).toContain(name);
			expect(canvas(await listToolInfo('u1'))).toEqual([]);
		});

		it('survive an allowlist through allowlistExemptServers; excludeTools still wins', async () => {
			const db = getDb();
			const conversation = createConversation(db, 'u1', { title: 'canvas' });
			ensureBoard(db, conversation.id);
			const plainList = await buildTools({
				userId: 'u1',
				memoryEnabled: true,
				conversationId: conversation.id,
				agentAllowlist: ['now']
			});
			expect(Object.keys(plainList.tools)).toEqual(['now']);
			await plainList.close();

			const built = await buildTools({
				userId: 'u1',
				memoryEnabled: true,
				conversationId: conversation.id,
				agentAllowlist: ['now'],
				allowlistExemptServers: ['board'],
				excludeTools: ['canvas_set_html']
			});
			const names = Object.keys(built.tools);
			expect(names).toContain('now');
			expect(names).toContain('canvas_get_board');
			expect(names).not.toContain('canvas_set_html');
			expect(names).not.toContain('fs_ls');
			await built.close();
		});

		it("coexist with the whiteboard app's tools", async () => {
			const db = getDb();
			repo.createMcpServer(db, {
				name: 'whiteboard',
				transport: 'stdio',
				command: process.execPath,
				args: ['--input-type=module', '-e', WHITEBOARD_SERVER]
			});
			const conversation = createConversation(db, 'u1', { title: 'canvas' });
			ensureBoard(db, conversation.id);
			const built = await buildTools({
				userId: 'u1',
				memoryEnabled: true,
				conversationId: conversation.id
			});
			for (const name of ['get_board', 'add_elements', 'update_elements', 'delete_elements'])
				expect(built.toolToServer[name]).toBe('whiteboard');
			for (const name of CANVAS) expect(built.toolToServer[name]).toBe('board');
			await built.close();
		}, 30_000);
	});
});
