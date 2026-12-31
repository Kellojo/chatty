import { expect, it } from 'vitest';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const { createCodeExecServer } = await import('./code-exec.js');
const { InMemoryTransport } = await import('@modelcontextprotocol/sdk/inmemory.js');
const { createMCPClient } = await import('@ai-sdk/mcp');

// In a file of its own: without the catastrophic-error handler this ends the whole process.
it('survives a script that grows a Set past the memory limit', async () => {
	const workspaceDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'code-exec-oom-'));
	const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
	const server = createCodeExecServer({
		userId: 'test-user',
		role: 'user',
		workspaceDir,
		documentsDir: path.join(workspaceDir, 'documents')
	});
	await server.connect(serverTransport);
	const client = await createMCPClient({ transport: clientTransport, maxRetries: 0 });
	try {
		const tool = (await client.tools()).code_exec as unknown as {
			execute: (input: unknown, opts: unknown) => Promise<{ isError?: boolean }>;
		};
		const run = (code: string) =>
			tool.execute({ code, memoryMb: 8, timeoutMs: 10_000 }, { toolCallId: 't1', messages: [] });
		const res = await run("const s = new Set(); for (let i = 0; ; i++) s.add('k' + i);");
		expect(res.isError).toBe(true);
		expect(JSON.stringify(res)).toContain('out of memory');
		// The slot is free again and later scripts still run.
		expect(JSON.stringify(await run('1 + 1'))).toContain('Result: 2');
	} finally {
		await client.close();
		await server.close();
		await fsp.rm(workspaceDir, { recursive: true, force: true });
	}
}, 20_000);
