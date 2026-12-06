import { afterEach, describe, expect, it, vi } from 'vitest';

vi.resetModules();
process.env.DATABASE_PATH = ':memory:';
process.env.APP_SECRET = 'test-secret-test-secret';

// Refresh tests hold or fail a listing; every other call lists for real.
const listHook = vi.hoisted(() => ({
	next: null as null | ((list: () => Promise<unknown>) => Promise<unknown>),
	calls: 0
}));
vi.mock('./clientManager.js', async (importOriginal) => {
	const actual = await importOriginal<typeof import('./clientManager.js')>();
	return {
		...actual,
		listServerTools: (...args: Parameters<typeof actual.listServerTools>) => {
			listHook.calls++;
			const hook = listHook.next;
			listHook.next = null;
			const list = () => actual.listServerTools(...args);
			return hook ? hook(list) : list();
		}
	};
});

const { StdioClientTransport } = await import('@modelcontextprotocol/sdk/client/stdio.js');
const pool = await import('./pool.js');
type McpServerRow = import('../db/repo/mcp-servers.js').McpServerRow;

const STDIO_SERVER = `
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
const server = new McpServer({ name: 'stdio-test', version: '0.0.0' });
server.registerTool('ping', { description: 'Replies pong' }, async () => ({
	content: [{ type: 'text', text: 'pong' }]
}));
await server.connect(new StdioServerTransport());
`;

function row(overrides: Partial<McpServerRow> = {}): McpServerRow {
	return {
		id: 'stdio-1',
		name: 'stdio-test',
		transport: 'stdio',
		command: process.execPath,
		args: JSON.stringify(['--input-type=module', '-e', STDIO_SERVER]),
		url: null,
		token_enc: null,
		enabled: 1,
		builtin: 0,
		load_mode: 'always',
		auth: 'token',
		oauth_client_id: null,
		oauth_client_secret_enc: null,
		oauth_scope: null,
		oauth_client_info_enc: null,
		tool_count: null,
		tool_tokens: null,
		owner_user_id: null,
		private: 0,
		...overrides
	};
}

function isAlive(pid: number | null | undefined): boolean {
	try {
		process.kill(pid!, 0);
		return true;
	} catch {
		return false;
	}
}

async function waitFor(check: () => boolean, ms = 5000): Promise<void> {
	const until = Date.now() + ms;
	while (!check() && Date.now() < until) await new Promise((r) => setTimeout(r, 25));
}

afterEach(async () => {
	await pool.closeAllMcpClients();
	vi.restoreAllMocks();
	listHook.next = null;
	listHook.calls = 0;
});

/** A promise the test settles by hand. */
function deferred<T = void>() {
	let resolve!: (value: T) => void;
	let reject!: (error: unknown) => void;
	const promise = new Promise<T>((res, rej) => {
		resolve = res;
		reject = rej;
	});
	return { promise, resolve, reject };
}

/** Makes the next tool listing wait until `gate` settles, then list for real (or fail). */
function holdNextList(gate: Promise<unknown>) {
	listHook.next = async (list) => {
		await gate;
		return list();
	};
}

describe('MCP client pool', () => {
	it('remembers tool lists past idle connections until the server is changed', async () => {
		expect(pool.cachedMcpTools(row())).toBeUndefined();
		(await pool.acquireMcpServer(row())).release();
		expect(pool.sweepIdleMcpClients(Date.now() + 1, 0)).toBe(1);
		expect(Object.keys(pool.cachedMcpTools(row())?.tools ?? {})).toEqual(['ping']);
		// Other connection settings are a different server as far as the cache goes.
		expect(pool.cachedMcpTools(row({ args: JSON.stringify(['-e', '0']) }))).toBeUndefined();
		pool.invalidateMcpServer('stdio-1');
		expect(pool.cachedMcpTools(row())).toBeUndefined();
	}, 30_000);

	it('reuses one connection across leases and closes it on shutdown', async () => {
		const startSpy = vi.spyOn(StdioClientTransport.prototype, 'start');
		const a = await pool.acquireMcpServer(row());
		const b = await pool.acquireMcpServer(row());
		expect(Object.keys(a.tools)).toEqual(['ping']);
		expect(b.tools).toBe(a.tools);
		expect(startSpy).toHaveBeenCalledTimes(1);
		a.release();
		b.release();
		const c = await pool.acquireMcpServer(row());
		c.release();
		expect(startSpy).toHaveBeenCalledTimes(1);
		const pid = (startSpy.mock.contexts[0] as InstanceType<typeof StdioClientTransport>).pid;
		expect(isAlive(pid)).toBe(true);
		await pool.closeAllMcpClients();
		expect(pool.pooledMcpClientCount()).toBe(0);
		await waitFor(() => !isAlive(pid));
		expect(isAlive(pid)).toBe(false);
	}, 30_000);

	it('shares one connect between concurrent acquires', async () => {
		const startSpy = vi.spyOn(StdioClientTransport.prototype, 'start');
		const leases = await Promise.all([1, 2, 3].map(() => pool.acquireMcpServer(row())));
		expect(startSpy).toHaveBeenCalledTimes(1);
		for (const lease of leases) lease.release();
	}, 30_000);

	it('opens a new connection when the server config changes', async () => {
		const startSpy = vi.spyOn(StdioClientTransport.prototype, 'start');
		(await pool.acquireMcpServer(row())).release();
		const edited = row({ args: JSON.stringify(['--input-type=module', '-e', STDIO_SERVER, 'x']) });
		expect(pool.poolKey(edited)).not.toBe(pool.poolKey(row()));
		(await pool.acquireMcpServer(edited)).release();
		expect(startSpy).toHaveBeenCalledTimes(2);
		expect(pool.pooledMcpClientCount()).toBe(1);
	}, 30_000);

	it('invalidation closes idle connections and reconnects on next acquire', async () => {
		const startSpy = vi.spyOn(StdioClientTransport.prototype, 'start');
		(await pool.acquireMcpServer(row())).release();
		pool.invalidateMcpServer('stdio-1');
		expect(pool.pooledMcpClientCount()).toBe(0);
		(await pool.acquireMcpServer(row())).release();
		expect(startSpy).toHaveBeenCalledTimes(2);
	}, 30_000);

	it('keeps a leased connection open until released, even when evicted', async () => {
		const closeSpy = vi.spyOn(StdioClientTransport.prototype, 'close');
		const lease = await pool.acquireMcpServer(row());
		lease.markBroken();
		await new Promise((r) => setTimeout(r, 50));
		expect(closeSpy).not.toHaveBeenCalled();
		lease.release();
		await waitFor(() => closeSpy.mock.calls.length > 0);
		expect(closeSpy).toHaveBeenCalled();
	}, 30_000);

	it('closes idle connections in the sweep', async () => {
		(await pool.acquireMcpServer(row())).release();
		expect(pool.sweepIdleMcpClients(Date.now(), 60_000)).toBe(0);
		expect(pool.sweepIdleMcpClients(Date.now() + 120_000, 60_000)).toBe(1);
		expect(pool.pooledMcpClientCount()).toBe(0);
	}, 30_000);

	it('backs off after a failed connect instead of retrying every turn', async () => {
		const startSpy = vi.spyOn(StdioClientTransport.prototype, 'start');
		const dead = row({ id: 'dead', args: JSON.stringify(['-e', 'process.exit(0)']) });
		await expect(pool.acquireMcpServer(dead)).rejects.toThrow();
		await expect(pool.acquireMcpServer(dead)).rejects.toThrow();
		expect(startSpy).toHaveBeenCalledTimes(1);
		pool.invalidateMcpServer('dead');
		await expect(pool.acquireMcpServer(dead)).rejects.toThrow();
		expect(startSpy).toHaveBeenCalledTimes(2);
	}, 30_000);

	it('refuses builtin servers', async () => {
		await expect(pool.acquireMcpServer(row({ transport: 'builtin' }))).rejects.toThrow(
			/not pooled/
		);
	});
	describe('refreshing remembered tool lists', () => {
		const names = () => Object.keys(pool.cachedMcpTools(row())?.tools ?? {});

		it('lists the tools again on the live connection and stamps the time', async () => {
			const startSpy = vi.spyOn(StdioClientTransport.prototype, 'start');
			(await pool.acquireMcpServer(row())).release();
			const before = pool.cachedMcpTools(row())!;
			await new Promise((r) => setTimeout(r, 5));
			await pool.refreshMcpTools(row());
			const after = pool.cachedMcpTools(row())!;
			expect(after.listedAt).toBeGreaterThan(before.listedAt);
			expect(after.tools).not.toBe(before.tools);
			expect(names()).toEqual(['ping']);
			// Leases now hand out the refreshed list, on the same connection.
			const lease = await pool.acquireMcpServer(row());
			expect(lease.tools).toBe(after.tools);
			lease.release();
			expect(startSpy).toHaveBeenCalledTimes(1);
		}, 30_000);

		it('shares one refresh between concurrent callers', async () => {
			(await pool.acquireMcpServer(row())).release();
			const calls = listHook.calls;
			const gate = deferred();
			holdNextList(gate.promise);
			const a = pool.refreshMcpTools(row());
			const b = pool.refreshMcpTools(row());
			gate.resolve();
			await Promise.all([a, b]);
			expect(listHook.calls - calls).toBe(1);
		}, 30_000);

		it('keeps the old list after a failure and stamps it so it waits a TTL', async () => {
			(await pool.acquireMcpServer(row())).release();
			const before = pool.cachedMcpTools(row())!;
			listHook.next = async () => {
				throw new Error('listing failed');
			};
			await new Promise((r) => setTimeout(r, 5));
			await pool.refreshMcpTools(row());
			const after = pool.cachedMcpTools(row())!;
			expect(after.tools).toBe(before.tools);
			expect(after.listedAt).toBeGreaterThan(before.listedAt);
		}, 30_000);

		it('drops a refresh that finishes after the server was invalidated', async () => {
			(await pool.acquireMcpServer(row())).release();
			const gate = deferred();
			holdNextList(gate.promise);
			const refresh = pool.refreshMcpTools(row());
			await new Promise((r) => setTimeout(r, 20));
			pool.invalidateMcpServer('stdio-1');
			gate.resolve();
			await refresh;
			expect(pool.cachedMcpTools(row())).toBeUndefined();
		}, 30_000);

		it("doesn't update a connection that was dropped as broken meanwhile", async () => {
			const lease = await pool.acquireMcpServer(row());
			lease.release();
			const gate = deferred();
			holdNextList(gate.promise);
			const refresh = pool.refreshMcpTools(row());
			await new Promise((r) => setTimeout(r, 20));
			const broken = await pool.acquireMcpServer(row());
			broken.markBroken();
			broken.release();
			gate.resolve();
			await refresh;
			// The broken connection keeps the tools it was opened with.
			expect(broken.tools).toBe(lease.tools);
			// The next acquire reconnects and gets a fresh list.
			const next = await pool.acquireMcpServer(row());
			expect(next.tools).not.toBe(lease.tools);
			next.release();
		}, 30_000);

		it('returns its lease, also when the server is backing off', async () => {
			const dead = row({ id: 'dead', args: JSON.stringify(['-e', 'process.exit(0)']) });
			await expect(pool.acquireMcpServer(dead)).rejects.toThrow();
			await expect(pool.refreshMcpTools(dead)).resolves.toBeUndefined();
			(await pool.acquireMcpServer(row())).release();
			await pool.refreshMcpTools(row());
			// Leases are back to zero: the sweep may close the idle connection.
			expect(pool.sweepIdleMcpClients(Date.now() + 1, 0)).toBe(1);
		}, 30_000);
	});
});
