import { error, json } from '@sveltejs/kit';
import { requireUser } from '$lib/server/auth/guards.js';
import { getDb } from '$lib/server/db/index.js';
import { getBoardForUser } from '$lib/server/boards/repo.js';
import { applyOps, BoardOpError, parseOps } from '$lib/server/boards/service.js';
import type { RequestHandler } from './$types';

/** User edits from the canvas: `{ ops: BoardOp[] }`, applied atomically. */
export const POST: RequestHandler = async ({ locals, params, request }) => {
	const user = requireUser(locals);
	const db = getDb();
	const board = getBoardForUser(db, user.id, params.id);
	if (!board) error(404, { message: 'Board not found' });
	const body = (await request.json().catch(() => null)) as { ops?: unknown } | null;
	try {
		const ops = parseOps(body?.ops);
		return json(applyOps(db, user.id, board.id, ops, { kind: 'user' }));
	} catch (e) {
		if (e instanceof BoardOpError) error(400, { message: e.message });
		throw e;
	}
};
