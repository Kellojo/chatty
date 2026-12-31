import { fileMediaType } from '$lib/coding-file-links.js';
import { requireUser } from '$lib/server/auth/guards.js';
import {
	contentDisposition,
	untrustedFileHeaders,
	untrustedFileType
} from '$lib/server/http/untrustedFile.js';
import { documentFileName, downloadDocument } from '$lib/server/paperless/client.js';
import { fromPaperless } from '$lib/server/paperless/serve.js';
import type { RequestHandler } from './$types';

/** A document straight from the signed-in user's Paperless: Chatty keeps no copy. */
export const GET: RequestHandler = async ({ locals, params }) => {
	const user = requireUser(locals);
	const { name, type, body } = await fromPaperless(user.id, params.id, downloadDocument);
	const mime = type ?? fileMediaType(name) ?? 'application/octet-stream';
	return new Response(new Uint8Array(body), {
		headers: {
			...untrustedFileHeaders(mime),
			'content-type': untrustedFileType(mime),
			'content-disposition': contentDisposition('inline', name),
			'cache-control': 'private, max-age=60'
		}
	});
};

/** Whether the document is there, without loading its file. */
export const HEAD: RequestHandler = async ({ locals, params }) => {
	const user = requireUser(locals);
	await fromPaperless(user.id, params.id, documentFileName);
	return new Response(null);
};
