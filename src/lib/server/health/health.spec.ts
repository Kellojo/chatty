import fsp from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { worstLevel } from '$lib/health.js';
import { openDatabase } from '../db/index.js';
import { createLogger, recentProblems } from '../logger.js';
import { checkIntegrity, groupTableSizes, lastIntegrityResult, measureTables } from './database.js';
import { diskCheck, failureCheck, healthReport, reachable, schemaCheck } from './report.js';
import { folderSize } from './storage.js';

const GB = 1024 ** 3;
let dir: string;

beforeAll(async () => {
	dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'chatty-health-'));
});
afterAll(() => fsp.rm(dir, { recursive: true, force: true }));

describe('checks', () => {
	it('warns when the disk runs low', () => {
		const level = (freeBytes: number) => diskCheck({ freeBytes, totalBytes: 100 * GB }).level;
		expect([level(50 * GB), level(3 * GB), level(GB / 2)]).toEqual(['ok', 'warning', 'error']);
		expect(diskCheck(null).level).toBe('warning');
	});

	it('tells missing migrations from a newer database', () => {
		expect(schemaCheck([1, 2], [1, 2]).level).toBe('ok');
		expect(schemaCheck([1], [1, 2]).level).toBe('error');
		expect(schemaCheck([1, 2, 3], [1, 2]).level).toBe('warning');
		expect(schemaCheck([1, 2, 3], [1, 3]).level).toBe('ok');
	});

	it('only minds failures when there are many', () => {
		const check = { id: 'runs', label: 'Agent runs' };
		const level = (total: number, failed: number) => failureCheck(check, { total, failed }).level;
		expect(level(0, 0)).toBe('ok');
		expect(level(2, 2)).toBe('ok');
		expect(level(100, 5)).toBe('ok');
		expect(level(10, 4)).toBe('warning');
	});

	it('picks the most serious level', () => {
		expect(worstLevel([])).toBe('ok');
		expect(worstLevel([{ level: 'ok' }, { level: 'warning' }])).toBe('warning');
		expect(worstLevel([{ level: 'error' }, { level: 'warning' }])).toBe('error');
	});

	it('tells whether a service accepts connections', async () => {
		const server = net.createServer((s) => s.end());
		await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
		const { port } = server.address() as net.AddressInfo;
		expect(await reachable(`ws://127.0.0.1:${port}/`)).toBe(true);
		await new Promise((r) => server.close(r));
		expect(await reachable(`ws://127.0.0.1:${port}/`)).toBe(false);
		expect(await reachable('not a url')).toBe(false);
	});
});

describe('storage', () => {
	it('groups table sizes, with the rest last', () => {
		expect(
			groupTableSizes([
				{ name: 'settings', bytes: 900 },
				{ name: 'messages', bytes: 100 },
				{ name: 'messages_fts_data', bytes: 300 },
				{ name: 'memory_fts', bytes: 50 }
			])
		).toEqual([
			{ label: 'Search index', bytes: 350 },
			{ label: 'Messages', bytes: 100 },
			{ label: 'Other', bytes: 900 }
		]);
	});

	it('adds up a folder, and reports a missing one', async () => {
		const root = path.join(dir, 'files');
		await fsp.mkdir(path.join(root, 'sub'), { recursive: true });
		await fsp.writeFile(path.join(root, 'a.txt'), '12345');
		await fsp.writeFile(path.join(root, 'sub', 'b.txt'), '123');
		expect(await folderSize(root)).toEqual({ bytes: 8, files: 2 });
		expect(await folderSize(path.join(dir, 'missing'))).toBeNull();
	});

	it('measures and checks a database in a worker', async () => {
		const file = path.join(dir, 'test.db');
		const db = openDatabase(file);
		try {
			const tables = await measureTables(file);
			expect(tables.find((t) => t.label === 'Messages')?.bytes).toBeGreaterThan(0);
			expect((await checkIntegrity(file)).ok).toBe(true);
			expect(lastIntegrityResult()?.problems).toEqual([]);
		} finally {
			db.close();
		}
	});

	it('rejects when the database cannot be opened', async () => {
		await expect(measureTables(path.join(dir, 'none.db'))).rejects.toThrow();
	});
});

describe('healthReport', () => {
	it('reports on a fresh database', async () => {
		const db = openDatabase(':memory:');
		const report = await healthReport(db);
		expect(report.checks.find((c) => c.id === 'schema')?.level).toBe('ok');
		expect(report.database.bytes).toBeGreaterThan(0);
		expect(report.contents.find((c) => c.label === 'Users')?.count).toBe(0);
		db.close();
	});
});

describe('recentProblems', () => {
	it('keeps the latest warnings and errors, newest first', () => {
		vi.spyOn(console, 'info').mockImplementation(() => {});
		vi.spyOn(console, 'warn').mockImplementation(() => {});
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const log = createLogger('test');
		for (let i = 0; i < 60; i++) log.warn(`w${i}`);
		log.info('fine');
		log.error('broken', { code: 1 });
		const problems = recentProblems();
		expect(problems).toHaveLength(50);
		expect(problems[0]).toMatchObject({ level: 'error', message: 'broken', data: '{"code":1}' });
		expect(problems[1].message).toBe('w59');
		vi.restoreAllMocks();
	});
});
