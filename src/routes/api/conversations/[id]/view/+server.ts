import { error, json } from '@sveltejs/kit';
import { z } from 'zod';
import { requireUser } from '$lib/server/auth/guards.js';
import { getDb } from '$lib/server/db/index.js';
import { getConversation } from '$lib/server/db/repo/conversations.js';
import { setBoardLastView } from '$lib/server/boards/repo.js';
import type { RequestHandler } from './$types';

const bodySchema = z.object({ view: z.enum(['chat', 'canvas']) });

/** Remembers whether the user is on the chat or its canvas; no-op without a canvas. */
export const PUT: RequestHandler = async ({ locals, params, request }) => {
	const user = requireUser(locals);
	const parsed = bodySchema.safeParse(await request.json().catch(() => null));
	if (!parsed.success) error(400, { message: "Expected { view: 'chat' | 'canvas' }" });
	const db = getDb();
	if (!getConversation(db, user.id, params.id)) {
		error(404, { message: 'Conversation not found' });
	}
	setBoardLastView(db, params.id, parsed.data.view);
	return json({ ok: true });
};
