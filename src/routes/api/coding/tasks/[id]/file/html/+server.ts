import { requireUser } from '$lib/server/auth/guards.js';
import { getDb } from '$lib/server/db/index.js';
import { readCodingFile } from '$lib/server/t3/files.js';
import {
	sandboxedHtmlError,
	sandboxedHtmlResponse,
	withDefaultColorScheme,
	withTruncatedNotice
} from '$lib/server/t3/html-render.js';
import { CodingTaskError } from '$lib/server/t3/tasks.js';
import type { RequestHandler } from './$types';

/**
 * An HTML file the coding agent linked to, rendered as a page: in the file
 * viewer's preview frame or in its own tab. Sandboxed, see HTML_RENDER_CSP.
 * `?scheme=light|dark` picks the background for pages that don't set one.
 */
export const GET: RequestHandler = async ({ locals, params, request, url }) => {
	const user = requireUser(locals);
	const path = url.searchParams.get('path');
	if (!path || path.length > 1024) return sandboxedHtmlError(400, 'Missing path');
	const param = url.searchParams.get('scheme');
	const scheme = param === 'light' || param === 'dark' ? param : null;
	try {
		const file = await readCodingFile(getDb(), user.id, params.id, path);
		if (!file.exists) return sandboxedHtmlError(404, 'This file no longer exists');
		if (file.binary) return sandboxedHtmlError(422, "This file isn't text, so it can't be shown");
		const html = withDefaultColorScheme(file.contents, scheme);
		return sandboxedHtmlResponse(request, file.truncated ? withTruncatedNotice(html) : html);
	} catch (e) {
		if (e instanceof CodingTaskError) return sandboxedHtmlError(e.status, e.message);
		throw e;
	}
};
