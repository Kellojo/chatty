import { Worker } from 'node:worker_threads';
import type { IntegrityResult, SizeEntry } from '$lib/health.js';
import { config } from '../config.js';

// Both jobs read the whole database file, which takes seconds on a large one.
// better-sqlite3 is synchronous, so they run in a worker with its own read-only
// connection instead of holding up every request. An eval'd CommonJS script
// survives bundling without a separate entry (like the grep worker in mcp/servers/fs.ts).
const WORKER_SOURCE = `
const { parentPort, workerData } = require('node:worker_threads');
const db = require('better-sqlite3')(workerData.path, { readonly: true, fileMustExist: true });
try {
	parentPort.postMessage(db.prepare(workerData.sql).all());
} finally {
	db.close();
}
`;

function queryInWorker<T>(sql: string, timeoutMs: number, path: string): Promise<T[]> {
	return new Promise((resolve, reject) => {
		const worker = new Worker(WORKER_SOURCE, { eval: true, workerData: { path, sql } });
		const timer = setTimeout(() => {
			reject(new Error(`Reading the database took longer than ${timeoutMs / 1000}s`));
			void worker.terminate();
		}, timeoutMs);
		worker.once('message', resolve);
		worker.once('error', reject);
		worker.once('exit', (code) => {
			clearTimeout(timer);
			// Does nothing once a result or error came through.
			reject(new Error(`The database worker exited with code ${code}`));
		});
	});
}

/** What a table's space is listed under; the first match wins. */
const TABLE_GROUPS: readonly [RegExp, string][] = [
	[/_fts(_|$)/, 'Search index'],
	[/^messages?(_|$)|^queued_messages$/, 'Messages'],
	[/^conversation/, 'Chats'],
	[/^board/, 'Canvas boards'],
	[/^memory_/, 'Memory history'],
	[/^coding_/, 'Coding tasks'],
	[/^proxy_requests$/, 'Request log'],
	[/^agent/, 'Agents and runs'],
	[/^(models|aa_models|providers|model_mappings)$/, 'Models and providers'],
	[/^(favicon_cache|source_sites|tool_images)$/, 'Site icons and image links']
];

/** Adds up table sizes per group, largest first; tables without one go to "Other" at the end. */
export function groupTableSizes(rows: readonly { name: string; bytes: number }[]): SizeEntry[] {
	const sizes = new Map<string, number>();
	let other = 0;
	for (const { name, bytes } of rows) {
		const label = TABLE_GROUPS.find(([pattern]) => pattern.test(name))?.[1];
		if (label) sizes.set(label, (sizes.get(label) ?? 0) + bytes);
		else other += bytes;
	}
	const entries = [...sizes]
		.map(([label, bytes]) => ({ label, bytes }))
		.sort((a, b) => b.bytes - a.bytes);
	return other > 0 ? [...entries, { label: 'Other', bytes: other }] : entries;
}

/** What fills the database file. Indexes count toward their table. */
export async function measureTables(path = config.DATABASE_PATH): Promise<SizeEntry[]> {
	return groupTableSizes(
		await queryInWorker<{ name: string; bytes: number }>(
			`SELECT COALESCE(m.tbl_name, s.name) AS name, SUM(s.pgsize) AS bytes
			 FROM dbstat s LEFT JOIN sqlite_master m ON m.name = s.name
			 WHERE s.aggregate = TRUE GROUP BY 1`,
			2 * 60_000,
			path
		)
	);
}

let lastIntegrity: IntegrityResult | null = null;
let checking: Promise<IntegrityResult> | null = null;

export function lastIntegrityResult(): IntegrityResult | null {
	return lastIntegrity;
}

/** Has SQLite look for damage in the database file. Joins a check that already runs. */
export function checkIntegrity(path = config.DATABASE_PATH): Promise<IntegrityResult> {
	checking ??= queryInWorker<{ quick_check: string }>('PRAGMA quick_check(20)', 10 * 60_000, path)
		.then((rows) => {
			const problems = rows.map((r) => r.quick_check).filter((line) => line !== 'ok');
			lastIntegrity = { checkedAt: Date.now(), ok: problems.length === 0, problems };
			return lastIntegrity;
		})
		.finally(() => {
			checking = null;
		});
	return checking;
}
