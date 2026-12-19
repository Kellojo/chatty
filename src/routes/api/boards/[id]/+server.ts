import { error, json } from '@sveltejs/kit';
import { requireUser } from '$lib/server/auth/guards.js';
import { getDb } from '$lib/server/db/index.js';
import { getBoardForUser, loadBoardSnapshot } from '$lib/server/boards/repo.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ locals, params }) => {
	const user = requireUser(locals);
	const db = getDb();
	const board = getBoardForUser(db, user.id, params.id);
	if (!board) error(404, { message: 'Board not found' });
	return json(loadBoardSnapshot(db, board));
};
