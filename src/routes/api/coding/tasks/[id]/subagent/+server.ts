import { error, json } from '@sveltejs/kit';
import { requireUser } from '$lib/server/auth/guards.js';
import { getDb } from '$lib/server/db/index.js';
import { codingRoute } from '$lib/server/t3/http.js';
import { readCodingSubagent } from '$lib/server/t3/subagent-thread.js';
import type { RequestHandler } from './$types';

/** A subagent of the task (`?call=<toolCallId>`) and its chat, read from T3. */
export const GET: RequestHandler = async ({ locals, params, url }) => {
	const user = requireUser(locals);
	const call = url.searchParams.get('call');
	if (!call || call.length > 512) error(400, { message: 'Missing subagent reference' });
	return json(await codingRoute(() => readCodingSubagent(getDb(), user.id, params.id, call)));
};
