import { error, json } from '@sveltejs/kit';
import { requireAdmin } from '$lib/server/auth/guards.js';
import { getDb } from '$lib/server/db/index.js';
import { runPrivacySelfTest, SelfTestUnavailableError } from '$lib/server/privacy/self-test.js';
import type { RequestHandler } from './$types';

/**
 * Runs the privacy check's 100 sample messages through the current Decisions
 * model and returns each one's scores (Settings → Private data → Test).
 */
export const POST: RequestHandler = async ({ locals }) => {
	requireAdmin(locals);
	try {
		return json(await runPrivacySelfTest(getDb()));
	} catch (e) {
		if (e instanceof SelfTestUnavailableError) error(409, { message: e.message });
		throw e;
	}
};
