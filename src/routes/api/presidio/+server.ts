import { json, error, isHttpError } from '@sveltejs/kit';
import { z } from 'zod';
import { requireAdmin } from '$lib/server/auth/guards.js';
import { getDb } from '$lib/server/db/index.js';
import {
	clearPresidioUrl,
	getPresidioInfo,
	savePresidioUrl
} from '$lib/server/privacy/presidio.js';
import type { RequestHandler } from './$types';

const urlSchema = z.object({ url: z.string().trim().min(1).max(2000) });

function refuseEnv(action: 'change' | 'remove') {
	const db = getDb();
	if (getPresidioInfo(db).source === 'env') {
		error(409, { message: `The URL is set by PRESIDIO_URL; ${action} it there.` });
	}
	return db;
}

/** Saves the Presidio URL (`{ url }`), only after the instance answers a test analysis. */
export const PUT: RequestHandler = async ({ locals, request }) => {
	requireAdmin(locals);
	const db = refuseEnv('change');
	const parsed = urlSchema.safeParse(await request.json().catch(() => null));
	if (!parsed.success) error(400, { message: 'Enter the Presidio URL' });
	try {
		await savePresidioUrl(db, parsed.data.url);
	} catch (e) {
		if (isHttpError(e)) throw e;
		error(400, { message: e instanceof Error ? e.message : 'Could not reach Presidio' });
	}
	return json(getPresidioInfo(db));
};

export const DELETE: RequestHandler = ({ locals }) => {
	requireAdmin(locals);
	const db = refuseEnv('remove');
	clearPresidioUrl(db);
	return json(getPresidioInfo(db));
};
