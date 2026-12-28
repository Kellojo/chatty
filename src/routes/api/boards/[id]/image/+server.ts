import { error } from '@sveltejs/kit';
import { z } from 'zod';
import { itemIdSchema, MAX_ITEMS_PER_BOARD } from '$lib/boards/ops.js';
import { requireUser } from '$lib/server/auth/guards.js';
import { getDb } from '$lib/server/db/index.js';
import { BrowserUnavailableError } from '$lib/server/browser/sessions.js';
import { getBoardForUser } from '$lib/server/boards/repo.js';
import { exportBoardImage } from '$lib/server/boards/screenshot.js';
import { BoardOpError } from '$lib/server/boards/service.js';
import type { RequestHandler } from './$types';

const bodySchema = z.object({
	theme: z.enum(['light', 'dark']).default('light'),
	/** Items and frames to show; the whole board when left out. */
	items: z.array(itemIdSchema).min(1).max(MAX_ITEMS_PER_BOARD).optional()
});

/** The board, or some of its items, as a PNG for the user to keep. */
export const POST: RequestHandler = async ({ locals, params, request }) => {
	const user = requireUser(locals);
	const db = getDb();
	const board = getBoardForUser(db, user.id, params.id);
	if (!board) error(404, { message: 'Board not found' });
	const body = bodySchema.safeParse(await request.json().catch(() => null));
	if (!body.success) error(400, { message: 'Invalid request' });
	try {
		const png = await exportBoardImage(db, board, {
			userId: user.id,
			ids: body.data.items,
			theme: body.data.theme
		});
		return new Response(new Uint8Array(png), {
			headers: { 'content-type': 'image/png', 'cache-control': 'no-store' }
		});
	} catch (e) {
		if (e instanceof BoardOpError) error(400, { message: e.message });
		if (e instanceof BrowserUnavailableError) error(503, { message: e.message });
		throw e;
	}
};
