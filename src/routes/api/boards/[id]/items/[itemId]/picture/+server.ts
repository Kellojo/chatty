import { error } from '@sveltejs/kit';
import { requireUser } from '$lib/server/auth/guards.js';
import { BrowserUnavailableError } from '$lib/server/browser/sessions.js';
import { getDb } from '$lib/server/db/index.js';
import { getBoardForUser } from '$lib/server/boards/repo.js';
import { pictureOfPage } from '$lib/server/boards/screenshot.js';
import type { RequestHandler } from './$types';

/**
 * A JPEG of an HTML item's page (`?v=` version, `?theme=`, `?large` for a sharper one), shown
 * instead of the live page on touch devices until they zoom in close. The page's size is also in the URL, so a resized page gets a new picture.
 */
export const GET: RequestHandler = async ({ locals, params, url }) => {
	const user = requireUser(locals);
	const db = getDb();
	const board = getBoardForUser(db, user.id, params.id);
	if (!board) error(404, { message: 'Board not found' });
	const v = url.searchParams.get('v');
	try {
		const jpeg = await pictureOfPage(db, board, params.itemId, {
			version: v != null && /^\d+$/.test(v) ? Number(v) : undefined,
			theme: url.searchParams.get('theme') === 'dark' ? 'dark' : 'light',
			size: url.searchParams.has('large') ? 'large' : 'small'
		});
		if (!jpeg) error(404, { message: 'Page not found' });
		return new Response(new Uint8Array(jpeg), {
			headers: { 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=86400' }
		});
	} catch (e) {
		if (e instanceof BrowserUnavailableError) error(503, { message: e.message });
		throw e;
	}
};
