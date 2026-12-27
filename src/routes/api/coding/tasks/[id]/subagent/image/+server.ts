import { error } from '@sveltejs/kit';
import { requireUser } from '$lib/server/auth/guards.js';
import { getDb } from '$lib/server/db/index.js';
import { codingRoute, stepImageResponse } from '$lib/server/t3/http.js';
import { readCodingStepImage } from '$lib/server/t3/subagent-activity.js';
import type { RequestHandler } from './$types';

/** The image one step (`?step=`) of the task's subagent `?call=` opened; `&thumb=1` for a small copy. */
export const GET: RequestHandler = async ({ locals, params, url }) => {
	const user = requireUser(locals);
	const call = url.searchParams.get('call');
	const step = url.searchParams.get('step');
	if (!call || !step || call.length > 512 || step.length > 512) {
		error(400, { message: 'Missing step reference' });
	}
	const thumb = url.searchParams.has('thumb');
	return stepImageResponse(
		await codingRoute(() => readCodingStepImage(getDb(), user.id, params.id, call, step, thumb))
	);
};
