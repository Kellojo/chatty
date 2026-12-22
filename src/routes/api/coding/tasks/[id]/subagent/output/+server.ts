import { error, json } from '@sveltejs/kit';
import { requireUser } from '$lib/server/auth/guards.js';
import { getDb } from '$lib/server/db/index.js';
import { codingRoute } from '$lib/server/t3/http.js';
import { readCodingSubagentOutput } from '$lib/server/t3/subagent-thread.js';
import type { RequestHandler } from './$types';

/** The output of one step (`?step=`) of the task's subagent `?call=`. */
export const GET: RequestHandler = async ({ locals, params, url }) => {
	const user = requireUser(locals);
	const call = url.searchParams.get('call');
	const step = url.searchParams.get('step');
	if (!call || !step || call.length > 512 || step.length > 512) {
		error(400, { message: 'Missing step reference' });
	}
	const output = await codingRoute(() =>
		readCodingSubagentOutput(getDb(), user.id, params.id, call, step)
	);
	return json({ output });
};
