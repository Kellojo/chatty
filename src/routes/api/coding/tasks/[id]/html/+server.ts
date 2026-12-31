import { requireUser } from '$lib/server/auth/guards.js';
import { getDb } from '$lib/server/db/index.js';
import {
	fetchHtmlRenderPage,
	sandboxedHtmlError,
	sandboxedHtmlResponse
} from '$lib/server/t3/html-render.js';
import { CodingTaskError } from '$lib/server/t3/tasks.js';
import type { RequestHandler } from './$types';

/**
 * A page the coding agent published with `html_render` (`?call=<toolCallId>`),
 * for Chatty's sandboxed preview frame. See HTML_RENDER_CSP.
 */
export const GET: RequestHandler = async ({ locals, params, request, url }) => {
	const user = requireUser(locals);
	const call = url.searchParams.get('call');
	if (!call || call.length > 512) return sandboxedHtmlError(400, 'Missing page reference');
	try {
		const page = await fetchHtmlRenderPage(getDb(), user.id, params.id, call);
		return sandboxedHtmlResponse(request, page.html);
	} catch (e) {
		if (e instanceof CodingTaskError) return sandboxedHtmlError(e.status, e.message);
		throw e;
	}
};
