import { error, json } from '@sveltejs/kit';
import { requireUser } from '$lib/server/auth/guards.js';
import { getDb } from '$lib/server/db/index.js';
import { codingRoute } from '$lib/server/t3/http.js';
import { readCodingSubagentActivity } from '$lib/server/t3/subagent-activity.js';
import type { RequestHandler } from './$types';

/** The latest steps of the task's subagent `?call=`, and the images it looked at. */
export const GET: RequestHandler = async ({ locals, params, url }) => {
	const user = requireUser(locals);
	const call = url.searchParams.get('call');
	if (!call || call.length > 512) error(400, { message: 'Missing subagent reference' });
	return json(
		await codingRoute(() => readCodingSubagentActivity(getDb(), user.id, params.id, call))
	);
};
