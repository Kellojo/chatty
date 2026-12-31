// What Settings → Health shows, as the server reports it.

export type HealthLevel = 'ok' | 'warning' | 'error';

export interface HealthCheck {
	id: string;
	label: string;
	level: HealthLevel;
	/** What was found, in a sentence. */
	detail: string;
	/** Page where the admin can look into it, as `resolve()` takes it. */
	href?: 'usage/requests' | 'agents' | 'settings/services';
}

export interface DatabaseHealth {
	/** The database file itself. */
	bytes: number;
	/** Changes not yet written back into the database file. */
	walBytes: number;
	/** Space inside the file left by deleted data, reused before the file grows. */
	freeBytes: number;
	/** The newest applied migration. */
	schemaVersion: number;
	migratedAt: number | null;
}

export interface LoggedProblem {
	/** Unique within the server process. */
	id: number;
	at: number;
	level: 'warn' | 'error';
	module: string;
	message: string;
	/** The logged details, as JSON. */
	data: string | null;
}

export interface HealthReport {
	checkedAt: number;
	checks: HealthCheck[];
	database: DatabaseHealth;
	/** The fullest disk Chatty stores data on; null when the system doesn't tell. */
	disk: { freeBytes: number; totalBytes: number } | null;
	memory: { usedBytes: number; limitBytes: number | null };
	startedAt: number;
	system: {
		version: string;
		node: string;
		sqlite: string;
		platform: string;
		timeZone: string;
	};
	activity: { replies: number; agentRuns: number; modelRequests: number };
	contents: { label: string; count: number }[];
	/** Warnings and errors logged since the server started, newest first. */
	problems: LoggedProblem[];
	/** The last integrity check since the server started. */
	integrity: IntegrityResult | null;
}

export interface SizeEntry {
	label: string;
	bytes: number;
}

export interface StorageReport {
	measuredAt: number;
	/** The folders Chatty keeps files in; null for one that can't be read. */
	folders: { label: string; bytes: number | null; files: number }[];
	/** What fills the database file, largest first; null when it couldn't be measured. */
	tables: SizeEntry[] | null;
}

export interface IntegrityResult {
	checkedAt: number;
	ok: boolean;
	/** What SQLite reported, empty when the database is fine. */
	problems: string[];
}

/** The most serious level among the checks. */
export function worstLevel(checks: readonly Pick<HealthCheck, 'level'>[]): HealthLevel {
	if (checks.some((c) => c.level === 'error')) return 'error';
	return checks.some((c) => c.level === 'warning') ? 'warning' : 'ok';
}
