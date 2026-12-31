import { error, redirect } from '@sveltejs/kit';
import { requireUser } from '$lib/server/auth/guards.js';
import { getDb } from '$lib/server/db/index.js';
import { getPaperlessAccount } from '$lib/server/db/repo/paperless.js';
import type { RequestHandler } from './$types';

/** Opens a document in the signed-in user's Paperless, whose address the page doesn't know. */
export const GET: RequestHandler = ({ locals, params }) => {
	const user = requireUser(locals);
	if (!/^[1-9]\d{0,9}$/.test(params.id)) error(404, { message: 'Document not found' });
	const account = getPaperlessAccount(getDb(), user.id);
	if (!account) error(404, { message: 'Paperless is not connected' });
	redirect(302, `${account.baseUrl}/documents/${params.id}`, { external: true });
};
