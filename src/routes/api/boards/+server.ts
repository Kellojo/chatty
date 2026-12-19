import { error, json } from '@sveltejs/kit';
import { z } from 'zod';
import { requireUser } from '$lib/server/auth/guards.js';
import { getDb } from '$lib/server/db/index.js';
import { getConversation } from '$lib/server/db/repo/conversations.js';
import { ensureBoard, loadBoardSnapshot } from '$lib/server/boards/repo.js';
import type { RequestHandler } from './$types';

const bodySchema = z.object({
	conversationId: z.string().min(1),
	preset: z.enum(['blank', 'design', 'trip', 'brainstorm']).optional()
});

/** Opens a conversation's canvas: creates its board on first use (idempotent). */
export const POST: RequestHandler = async ({ locals, request }) => {
	const user = requireUser(locals);
	const parsed = bodySchema.safeParse(await request.json().catch(() => null));
	if (!parsed.success) error(400, { message: 'Expected { conversationId }' });
	const db = getDb();
	const conversation = getConversation(db, user.id, parsed.data.conversationId);
	if (!conversation || conversation.kind !== 'chat') error(404, { message: 'Conversation not found' });
	const board = ensureBoard(db, conversation.id, parsed.data.preset);
	return json(loadBoardSnapshot(db, board));
};
