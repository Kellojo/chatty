import { error, json } from '@sveltejs/kit';
import { requireUser } from '$lib/server/auth/guards.js';
import { describeTabs } from '$lib/server/browser/sessions.js';
import { getDb } from '$lib/server/db/index.js';
import { getConversation } from '$lib/server/db/repo/conversations.js';
import type { RequestHandler } from './$types';

/** The tabs of this chat's browser; empty when it isn't open. */
export const GET: RequestHandler = async ({ locals, params }) => {
	const user = requireUser(locals);
	if (!getConversation(getDb(), user.id, params.id)) error(404, { message: 'Chat not found' });
	return json({ tabs: await describeTabs(params.id, user.id) });
};
