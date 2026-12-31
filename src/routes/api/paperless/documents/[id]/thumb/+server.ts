import { error } from '@sveltejs/kit';
import { requireUser } from '$lib/server/auth/guards.js';
import { untrustedFileHeaders } from '$lib/server/http/untrustedFile.js';
import { documentThumbnail } from '$lib/server/paperless/client.js';
import { fromPaperless } from '$lib/server/paperless/serve.js';
import type { RequestHandler } from './$types';

/** Paperless's own picture of a document's first page. */
export const GET: RequestHandler = async ({ locals, params }) => {
	const user = requireUser(locals);
	const { type, body } = await fromPaperless(user.id, params.id, documentThumbnail);
	if (!type?.startsWith('image/')) error(502, { message: 'Paperless sent no picture' });
	return new Response(new Uint8Array(body), {
		headers: {
			...untrustedFileHeaders(type),
			'content-type': type,
			'cache-control': 'private, max-age=3600'
		}
	});
};
