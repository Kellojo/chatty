import { error, json } from '@sveltejs/kit';
import { requireAdmin } from '$lib/server/auth/guards.js';
import { checkIntegrity } from '$lib/server/health/database.js';
import { createLogger } from '$lib/server/logger.js';
import type { RequestHandler } from './$types';

const log = createLogger('health');

/** Has SQLite check the database file for damage. */
export const POST: RequestHandler = async ({ locals }) => {
	requireAdmin(locals);
	try {
		return json(await checkIntegrity());
	} catch (e) {
		log.error('Integrity check failed to run', {
			error: e instanceof Error ? e.message : String(e)
		});
		error(500, { message: 'The integrity check could not run' });
	}
};
