import { error } from '@sveltejs/kit';
import { requireUser } from '$lib/server/auth/guards.js';
import { getDb } from '$lib/server/db/index.js';
import { getTimeFormat } from '$lib/server/db/repo/user-settings.js';
import { codingRoute } from '$lib/server/t3/http.js';
import { readCodingSubagent } from '$lib/server/t3/subagent-thread.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params, url }) => {
	const user = requireUser(locals);
	const call = url.searchParams.get('call');
	if (!call || call.length > 512) error(404, { message: 'Subagent not found' });
	const db = getDb();
	return {
		...(await codingRoute(() => readCodingSubagent(db, user.id, params.id, call))),
		timeFormat: getTimeFormat(db, user.id)
	};
};
