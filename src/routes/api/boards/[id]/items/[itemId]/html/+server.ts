import { requireUser } from '$lib/server/auth/guards.js';
import { getDb } from '$lib/server/db/index.js';
import { getBoardForUser, getItemHtml } from '$lib/server/boards/repo.js';
import { sandboxedHtmlError, sandboxedHtmlResponse } from '$lib/server/t3/html-render.js';
import type { RequestHandler } from './$types';

/**
 * An HTML item's page (`?v=` picks a version, default the current one), served sandboxed on an
 * opaque origin exactly like coding html_render pages (PLAN.md §2, decision 6).
 */
export const GET: RequestHandler = ({ locals, params, request, url }) => {
	const user = requireUser(locals);
	const db = getDb();
	const board = getBoardForUser(db, user.id, params.id);
	if (!board) return sandboxedHtmlError(404, 'Board not found');
	const v = url.searchParams.get('v');
	const n = v != null && /^\d+$/.test(v) ? Number(v) : undefined;
	const page = getItemHtml(db, board.id, params.itemId, n);
	if (!page) return sandboxedHtmlError(404, 'Page not found');
	return sandboxedHtmlResponse(request, page.content);
};
