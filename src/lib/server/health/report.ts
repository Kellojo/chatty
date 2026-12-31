import fsp from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import { getHeapStatistics } from 'node:v8';
import type { DatabaseHealth, HealthCheck, HealthLevel, HealthReport } from '$lib/health.js';
import { formatBytes } from '$lib/formats.js';
import { version } from '$lib/version.js';
import { listActiveStreamIds } from '../chat/streams.js';
import { config } from '../config.js';
import type { Db } from '../db/index.js';
import { listDueScheduleAgents } from '../db/repo/agents.js';
import { listEnabledCodingEnvironments } from '../db/repo/coding-environments.js';
import { countProxyRequests, proxyRequestStats } from '../db/repo/proxy-requests.js';
import { recentProblems } from '../logger.js';
import { getPresidioUrl } from '../privacy/presidio.js';
import { lastIntegrityResult } from './database.js';
import { fullestDisk } from './storage.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const GB = 1024 ** 3;
/** The scheduler looks every 30 seconds, so an agent this late means it doesn't. */
const SCHEDULE_LATE_MS = 10 * 60_000;
const PROBE_TIMEOUT_MS = 2_000;

const plural = (n: number, one: string, many = `${one}s`) =>
	`${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

// ── The single checks ────────────────────────────────────────────────────────

export function diskCheck(disk: HealthReport['disk']): HealthCheck {
	if (!disk) {
		return {
			id: 'disk',
			label: 'Disk space',
			level: 'warning',
			detail: 'Could not read how much space is left.'
		};
	}
	const level: HealthLevel =
		disk.freeBytes < GB ? 'error' : disk.freeBytes < 5 * GB ? 'warning' : 'ok';
	return {
		id: 'disk',
		label: 'Disk space',
		level,
		detail: `${formatBytes(disk.freeBytes)} free of ${formatBytes(disk.totalBytes)}.${
			level === 'ok' ? '' : ' Chatty stops saving once the disk is full.'
		}`
	};
}

/** Compares the applied migrations with the ones this version ships. */
export function schemaCheck(applied: readonly number[], shipped: readonly number[]): HealthCheck {
	const base = { id: 'schema', label: 'Database schema' };
	const done = new Set(applied);
	const missing = shipped.filter((v) => !done.has(v)).length;
	if (missing > 0) {
		return {
			...base,
			level: 'error',
			detail: `${plural(missing, 'migration')} not applied yet. Restart Chatty to apply ${missing === 1 ? 'it' : 'them'}.`
		};
	}
	// Only a higher number counts: unmerged work can leave an applied one that was renumbered since.
	if (shipped.length > 0 && Math.max(...applied) > Math.max(...shipped)) {
		return {
			...base,
			level: 'warning',
			detail: 'The database was used by a newer version of Chatty. Some things may not work.'
		};
	}
	return { ...base, level: 'ok', detail: `Up to date, ${plural(applied.length, 'migration')}.` };
}

/** A few failures are normal; many, or most of them, are worth a look. */
export function failureCheck(
	check: Pick<HealthCheck, 'id' | 'label' | 'href'>,
	{ total, failed }: { total: number; failed: number }
): HealthCheck {
	return {
		...check,
		level: failed >= 3 && failed / total >= 0.2 ? 'warning' : 'ok',
		detail:
			total === 0
				? 'None in the last 24 hours.'
				: failed === 0
					? `All ${total.toLocaleString('en-US')} in the last 24 hours went through.`
					: `${failed.toLocaleString('en-US')} of ${total.toLocaleString('en-US')} failed in the last 24 hours.`
	};
}

function memoryCheck(memory: HealthReport['memory']): HealthCheck {
	const heap = getHeapStatistics();
	// Past the heap limit Node.js exits; past the container's, the container is killed.
	const share = Math.max(
		heap.used_heap_size / heap.heap_size_limit,
		memory.limitBytes ? memory.usedBytes / memory.limitBytes : 0
	);
	return {
		id: 'memory',
		label: 'Memory',
		level: share > 0.95 ? 'error' : share > 0.85 ? 'warning' : 'ok',
		detail: `${formatBytes(memory.usedBytes)} in use${
			memory.limitBytes ? ` of ${formatBytes(memory.limitBytes)}` : ''
		}.${share > 0.85 ? ' Chatty restarts when it runs out.' : ''}`
	};
}

function schedulerCheck(db: Db, now: number): HealthCheck {
	const late = listDueScheduleAgents(db, now - SCHEDULE_LATE_MS).length;
	return {
		id: 'scheduler',
		label: 'Agent schedule',
		level: late > 0 ? 'warning' : 'ok',
		detail:
			late > 0
				? `${plural(late, 'agent')} should have started over 10 minutes ago.`
				: 'No agent is late.',
		href: 'agents'
	};
}

/** Whether something accepts connections at the URL's host and port. */
export function reachable(url: string, timeoutMs = PROBE_TIMEOUT_MS): Promise<boolean> {
	return new Promise((resolve) => {
		let target: URL;
		try {
			target = new URL(url);
		} catch {
			return resolve(false);
		}
		const secure = target.protocol === 'https:' || target.protocol === 'wss:';
		const socket = net.connect({
			host: target.hostname.replace(/^\[|\]$/g, ''),
			port: Number(target.port) || (secure ? 443 : 80)
		});
		const finish = (ok: boolean) => {
			socket.destroy();
			resolve(ok);
		};
		socket.setTimeout(timeoutMs, () => finish(false));
		socket.once('connect', () => finish(true));
		socket.once('error', () => finish(false));
	});
}

/** The optional services that are set up. */
async function serviceChecks(db: Db): Promise<HealthCheck[]> {
	const services = [
		{ id: 'browser', label: 'Browser', url: config.BROWSER_WS_URL, href: undefined },
		{
			id: 'presidio',
			label: 'Presidio',
			url: getPresidioUrl(db),
			href: 'settings/services' as const
		}
	];
	return Promise.all(
		services.flatMap(({ id, label, url, href }) =>
			url
				? [
						reachable(url).then((ok): HealthCheck => ({
							id,
							label,
							level: ok ? 'ok' : 'warning',
							detail: ok ? 'Reachable.' : 'Set up, but not reachable.',
							href
						}))
					]
				: []
		)
	);
}

/** Everyone's coding environments, as counts only: their names are their owners' business. */
function codingCheck(db: Db): HealthCheck[] {
	const environments = listEnabledCodingEnvironments(db);
	if (environments.length === 0) return [];
	const failing = environments.filter(
		(e) => e.status === 'error' || e.status === 'unauthorized'
	).length;
	return [
		{
			id: 'coding',
			label: 'Coding environments',
			level: failing > 0 ? 'warning' : 'ok',
			detail:
				failing > 0
					? `${failing} of ${plural(environments.length, 'environment')} can't be reached or rejected the token.`
					: `${plural(environments.length, 'environment')} connected, no problems.`
		}
	];
}

// ── The report ───────────────────────────────────────────────────────────────

async function shippedMigrations(): Promise<number[]> {
	const files = await fsp.readdir(path.join(process.cwd(), 'migrations')).catch(() => []);
	return files.filter((f) => /^\d{4}_.*\.sql$/.test(f)).map((f) => Number(f.slice(0, 4)));
}

const fileSize = (file: string) =>
	fsp.stat(file).then(
		(s) => s.size,
		() => 0
	);

async function databaseHealth(db: Db): Promise<DatabaseHealth> {
	const pragma = (name: string) => db.pragma(name, { simple: true }) as number;
	const last = db
		.prepare('SELECT version, applied_at FROM _migrations ORDER BY version DESC LIMIT 1')
		.get() as { version: number; applied_at: number } | undefined;
	return {
		bytes: pragma('page_count') * pragma('page_size'),
		walBytes: await fileSize(`${config.DATABASE_PATH}-wal`),
		freeBytes: pragma('freelist_count') * pragma('page_size'),
		schemaVersion: last?.version ?? 0,
		migratedAt: last?.applied_at ?? null
	};
}

function memoryUse(): HealthReport['memory'] {
	// Without a container limit this is 0, or a number beyond any real machine.
	const limit = process.constrainedMemory();
	return {
		usedBytes: process.memoryUsage.rss(),
		limitBytes: limit > 0 && limit < 1024 * 1024 * GB ? limit : null
	};
}

function agentRunCounts(db: Db, since: number) {
	return db
		.prepare(
			`SELECT COUNT(*) AS total, COALESCE(SUM(status = 'failed'), 0) AS failed
			 FROM agent_runs WHERE started_at >= ?`
		)
		.get(since) as { total: number; failed: number };
}

function contents(db: Db): HealthReport['contents'] {
	const count = (sql: string) =>
		(db.prepare(`SELECT COUNT(*) AS n ${sql}`).get() as { n: number }).n;
	return [
		{ label: 'Users', count: count('FROM user') },
		{ label: 'Chats', count: count('FROM conversations WHERE deleted_at IS NULL') },
		{ label: 'Chats in trash', count: count('FROM conversations WHERE deleted_at IS NOT NULL') },
		{ label: 'Messages', count: count('FROM messages') },
		{ label: 'Attachments', count: count('FROM attachments') },
		{ label: 'Canvas boards', count: count('FROM boards') },
		{ label: 'Agents', count: count('FROM agents') }
	];
}

export async function healthReport(db: Db, now = Date.now()): Promise<HealthReport> {
	const [database, disk, shipped, services] = await Promise.all([
		databaseHealth(db),
		fullestDisk(),
		shippedMigrations(),
		serviceChecks(db)
	]);
	const memory = memoryUse();
	const applied = (
		db.prepare('SELECT version FROM _migrations').all() as { version: number }[]
	).map((r) => r.version);
	const integrity = lastIntegrityResult();
	const checks: HealthCheck[] = [
		schemaCheck(applied, shipped),
		diskCheck(disk),
		memoryCheck(memory),
		failureCheck(
			{ id: 'requests', label: 'Model requests', href: 'usage/requests' },
			proxyRequestStats(db, { from: now - DAY_MS })
		),
		failureCheck(
			{ id: 'runs', label: 'Agent runs', href: 'agents' },
			agentRunCounts(db, now - DAY_MS)
		),
		schedulerCheck(db, now),
		...services,
		...codingCheck(db)
	];
	if (integrity && !integrity.ok) {
		checks.unshift({
			id: 'integrity',
			label: 'Database integrity',
			level: 'error',
			detail: 'The last integrity check found damage. Restore a backup.'
		});
	}
	return {
		checkedAt: now,
		checks,
		database,
		disk,
		memory,
		startedAt: now - Math.round(process.uptime() * 1000),
		system: {
			version,
			node: process.versions.node,
			sqlite: (db.prepare('SELECT sqlite_version() AS v').get() as { v: string }).v,
			platform: `${process.platform} ${process.arch}`,
			timeZone: config.TZ
		},
		activity: {
			replies: listActiveStreamIds().length,
			agentRuns: (
				db.prepare("SELECT COUNT(*) AS n FROM agent_runs WHERE status = 'running'").get() as {
					n: number;
				}
			).n,
			modelRequests: countProxyRequests(db).running
		},
		contents: contents(db),
		problems: recentProblems(),
		integrity
	};
}
