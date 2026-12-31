import { requireAdmin } from '$lib/server/auth/guards.js';
import { getDb } from '$lib/server/db/index.js';
import { getTimeFormat } from '$lib/server/db/repo/user-settings.js';
import { healthReport } from '$lib/server/health/report.js';
import { storageReport } from '$lib/server/health/storage.js';
import { orStream } from '$lib/server/streaming.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, depends }) => {
	depends('settings:health');
	const admin = requireAdmin(locals);
	const db = getDb();
	// Streamed: the first measurement reads the whole database, and an unreachable
	// service takes a moment to give up on.
	const [health, storage] = await Promise.all([
		orStream(healthReport(db)),
		orStream(storageReport())
	]);
	return {
		health: health.value,
		storage: storage.value,
		timeFormat: getTimeFormat(db, admin.id)
	};
};
