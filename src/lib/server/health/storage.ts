import type { Dirent } from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import type { StorageReport } from '$lib/health.js';
import { config } from '../config.js';
import { createLogger } from '../logger.js';
import { measureTables } from './database.js';

const log = createLogger('health');

/** Walking workspaces and reading the whole database is slow, so a result is kept this long. */
const CACHE_MS = 5 * 60_000;

/** Every folder Chatty keeps files in, besides the database's. */
const FOLDERS = [
	{ label: 'Workspaces', path: config.WORKSPACES_VOLUME },
	{ label: 'Documents', path: config.DOCUMENTS_VOLUME },
	{ label: 'Memory notes', path: config.MEMORY_VOLUME },
	{ label: 'Skills', path: config.SKILLS_VOLUME }
];

/** Size of all files under `root`, without following symlinks; null when it can't be read. */
export async function folderSize(root: string): Promise<{ bytes: number; files: number } | null> {
	let bytes = 0;
	let files = 0;
	const pending = [root];
	for (let dir = pending.pop(); dir !== undefined; dir = pending.pop()) {
		let entries: Dirent[];
		try {
			entries = await fsp.readdir(dir, { withFileTypes: true });
		} catch {
			if (dir === root) return null;
			// Removed meanwhile, or not ours to read.
			continue;
		}
		for (const entry of entries) {
			const full = path.join(dir, entry.name);
			if (entry.isDirectory()) pending.push(full);
			else if (entry.isFile()) {
				const stat = await fsp.lstat(full).catch(() => null);
				if (!stat) continue;
				bytes += stat.size;
				files++;
			}
		}
	}
	return { bytes, files };
}

/** The disk with the least space left among those holding Chatty's data. */
export async function fullestDisk(): Promise<{ freeBytes: number; totalBytes: number } | null> {
	const paths = [path.dirname(config.DATABASE_PATH), ...FOLDERS.map((f) => f.path)];
	const disks = await Promise.all(
		paths.map((p) =>
			fsp.statfs(p).then(
				(s) => ({ freeBytes: s.bavail * s.bsize, totalBytes: s.blocks * s.bsize }),
				() => null
			)
		)
	);
	return disks
		.filter((d) => d !== null)
		.reduce<{ freeBytes: number; totalBytes: number } | null>(
			(least, d) => (!least || d.freeBytes < least.freeBytes ? d : least),
			null
		);
}

async function measure(): Promise<StorageReport> {
	const [folders, tables] = await Promise.all([
		Promise.all(
			FOLDERS.map(async ({ label, path: folder }) => {
				const size = await folderSize(folder);
				return { label, bytes: size?.bytes ?? null, files: size?.files ?? 0 };
			})
		),
		measureTables().catch((e: unknown) => {
			log.warn('Could not measure the database tables', {
				error: e instanceof Error ? e.message : String(e)
			});
			return null;
		})
	]);
	return { measuredAt: Date.now(), folders, tables };
}

let cached: StorageReport | null = null;
let measuring: Promise<StorageReport> | null = null;

/** Where Chatty's space goes. Never rejects; what can't be measured is null. */
export function storageReport(): Promise<StorageReport> {
	if (cached && Date.now() - cached.measuredAt < CACHE_MS) return Promise.resolve(cached);
	measuring ??= measure()
		.then((report) => (cached = report))
		.finally(() => {
			measuring = null;
		});
	return measuring;
}
