import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import path from 'node:path';
import fsp from 'node:fs/promises';
import os from 'node:os';

const { createCodeExecServer } = await import('./code-exec.js');
const { InMemoryTransport } = await import('@modelcontextprotocol/sdk/inmemory.js');
const { createMCPClient } = await import('@ai-sdk/mcp');

let tmpDir: string;

beforeAll(async () => {
	tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'code-exec-test-'));
});

afterAll(async () => {
	await fsp.rm(tmpDir, { recursive: true, force: true });
});

async function callCodeExec(
	args: Record<string, unknown>,
	ctxOverrides: { workspaceDir?: string | null } = {}
) {
	const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
	const ctx = {
		userId: 'test-user',
		role: 'user',
		workspaceDir: tmpDir,
		documentsDir: path.join(tmpDir, 'documents'),
		...ctxOverrides
	};
	const server = createCodeExecServer(ctx);
	await server.connect(serverTransport);
	const client = await createMCPClient({ transport: clientTransport, maxRetries: 0 });
	try {
		const tools = await client.tools();
		const tool = tools.code_exec as unknown as {
			execute: (input: unknown, opts: unknown) => Promise<unknown>;
		};
		return await tool.execute(args, { toolCallId: 't1', messages: [] });
	} finally {
		await client.close();
		await server.close();
	}
}

function resultText(res: unknown): string {
	const r = res as { content?: Array<{ type: string; text?: string }> };
	return r.content?.[0]?.text ?? '';
}

describe('code-exec server', () => {
	it('executes simple arithmetic', async () => {
		const res = await callCodeExec({ code: '2 + 2' });
		expect(resultText(res)).toContain('Result: 4');
	});

	it('captures console.log output via log()', async () => {
		const res = await callCodeExec({ code: "log('hello world'); 'done'" });
		const text = resultText(res);
		expect(text).toContain('hello world');
		expect(text).toContain('Result: done');
	});

	it('captures console.log calls', async () => {
		const res = await callCodeExec({ code: 'console.log("Hello, World!");' });
		const text = resultText(res);
		expect(text).toContain('Hello, World!');
	});

	it('captures console.error and formats objects', async () => {
		const res = await callCodeExec({ code: 'console.error("oops", { a: 1 });' });
		const text = resultText(res);
		expect(text).toContain('oops');
		expect(text).toContain('{"a":1}');
	});

	it('handles syntax errors gracefully', async () => {
		const res = await callCodeExec({ code: 'this is not valid javascript @@' });
		expect((res as { isError?: boolean }).isError).toBe(true);
	});

	it('enforces timeout on infinite loops', async () => {
		const res = await callCodeExec({ code: 'while (true) {}', timeoutMs: 1000 });
		expect((res as { isError?: boolean }).isError).toBe(true);
	});

	it('can read files from workspace', async () => {
		await fsp.writeFile(path.join(tmpDir, 'test.txt'), 'hello file');
		const res = await callCodeExec({ code: "readFile('test.txt')" });
		expect(resultText(res)).toContain('hello file');
	});

	it('can write files to workspace', async () => {
		await callCodeExec({ code: "writeFile('output.txt', 'written content')" });
		const content = await fsp.readFile(path.join(tmpDir, 'output.txt'), 'utf-8');
		expect(content).toBe('written content');
	});

	it('creates a not-yet-existing workspace dir before running', async () => {
		const fresh = path.join(tmpDir, 'fresh-conversation', 'workspace');
		const res = await callCodeExec(
			{ code: "writeFile('fib.csv', '1,1,2,3'); readFile('fib.csv')" },
			{ workspaceDir: fresh }
		);
		expect((res as { isError?: boolean }).isError).toBeFalsy();
		expect(resultText(res)).toContain('Result: 1,1,2,3');
		expect(await fsp.readFile(path.join(fresh, 'fib.csv'), 'utf-8')).toBe('1,1,2,3');
	});

	it('refuses to write through a symlink', async () => {
		const target = path.join(tmpDir, 'link-target.txt');
		await fsp.writeFile(target, 'original');
		try {
			await fsp.symlink(target, path.join(tmpDir, 'link.txt'));
		} catch {
			// Symlinks need extra privileges on Windows; nothing to test there.
			expect(true).toBe(true);
			return;
		}
		const res = await callCodeExec({ code: "writeFile('link.txt', 'changed')" });
		expect((res as { isError?: boolean }).isError).toBe(true);
		expect(await fsp.readFile(target, 'utf-8')).toBe('original');
	});

	it('rejects timeouts and memory limits below the minimum', async () => {
		const tooFast = await callCodeExec({ code: '1', timeoutMs: 0 }).catch((e: unknown) => e);
		const tooSmall = await callCodeExec({ code: '1', memoryMb: 1 }).catch((e: unknown) => e);
		for (const res of [tooFast, tooSmall]) {
			const failed =
				res instanceof Error || (res as { isError?: boolean } | undefined)?.isError === true;
			expect(failed).toBe(true);
		}
	});

	it('prevents path traversal outside workspace', async () => {
		const res = await callCodeExec({ code: "readFile('../etc/passwd')" });
		expect((res as { isError?: boolean }).isError).toBe(true);
	});

	it('keeps the concurrency cap working after early-returning calls', async () => {
		// These fail before taking a slot; they used to give one back anyway.
		for (let i = 0; i < 5; i++) {
			const res = await callCodeExec({ code: '1' }, { workspaceDir: null });
			expect((res as { isError?: boolean }).isError).toBe(true);
		}
		const busy = 'const end = Date.now() + 400; while (Date.now() < end) {} 1';
		const results = await Promise.all(
			Array.from({ length: 5 }, () => callCodeExec({ code: busy, timeoutMs: 5000 }))
		);
		const rejected = results.filter((r) => resultText(r).includes('Too many concurrent'));
		expect(rejected).toHaveLength(1);
	});

	it('formats object results as JSON', async () => {
		const res = await callCodeExec({ code: '({ a: 1, b: [2, 3] })' });
		expect(resultText(res)).toContain('Result: {"a":1,"b":[2,3]}');
	});

	it('awaits promise results', async () => {
		const res = await callCodeExec({ code: 'Promise.resolve(41).then((n) => n + 1)' });
		expect(resultText(res)).toContain('Result: 42');
	});

	it('times out a promise that never settles', async () => {
		const res = await callCodeExec({ code: 'new Promise(() => {})', timeoutMs: 300 });
		expect((res as { isError?: boolean }).isError).toBe(true);
	});

	it('stops collecting console output past the output cap', async () => {
		const res = await callCodeExec({
			code: "for (let i = 0; i < 200; i++) console.log('x'.repeat(1024)); 'end'"
		});
		const text = resultText(res);
		expect(text).toContain('... truncated');
		expect(text.length).toBeLessThan(70 * 1024);
	});

	it('refuses to write oversized files', async () => {
		const res = await callCodeExec({ code: "writeFile('big.txt', 'x'.repeat(6 * 1024 * 1024))" });
		expect((res as { isError?: boolean }).isError).toBe(true);
	});

	it('caps what one run writes in all', async () => {
		const res = await callCodeExec({
			code: "const s = 'x'.repeat(5 * 1024 * 1024); let n = 0; try { for (; n < 20; n++) writeFile('same.txt', s); } catch (e) { `${n} ${e.message}` }"
		});
		expect(resultText(res)).toContain('Result: 10 a run can write 50MB in all');
	});

	it('handles undefined return value gracefully', async () => {
		const res = await callCodeExec({ code: 'var x = 1;' });
		const text = resultText(res);
		expect(text).toContain('no output');
	});
});
