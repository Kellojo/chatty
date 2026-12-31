import { error } from '@sveltejs/kit';
import { requireUser } from '$lib/server/auth/guards.js';
import { getDb } from '$lib/server/db/index.js';
import {
	contentDisposition,
	untrustedFileHeaders,
	untrustedFileType
} from '$lib/server/http/untrustedFile.js';
import { fileMediaType, splitFilePath } from '$lib/coding-file-links.js';
import { openCodingFile } from '$lib/server/t3/files.js';
import { codingRoute } from '$lib/server/t3/http.js';
import type { RequestHandler } from './$types';

const PASSED_ON = ['content-length', 'content-range', 'accept-ranges'];

/**
 * The bytes of a file the coding agent linked to, streamed from its machine with range
 * support (Safari only plays media served that way). Media opens in the page; any other
 * type, or `?download=1`, is a download.
 */
export const GET: RequestHandler = async ({ locals, params, url, request }) => {
	const user = requireUser(locals);
	const path = url.searchParams.get('path');
	if (!path || path.length > 1024) error(400, { message: 'Missing path' });
	const upstream = await codingRoute(() =>
		openCodingFile(getDb(), user.id, params.id, path, request.headers.get('range'))
	);
	const { name } = splitFilePath(path);
	const mediaType = fileMediaType(name);
	const type = mediaType ?? 'application/octet-stream';
	const inline = mediaType !== null && !url.searchParams.has('download');
	const headers = new Headers({
		...untrustedFileHeaders(type),
		'content-type': untrustedFileType(type),
		'content-disposition': contentDisposition(inline ? 'inline' : 'attachment', name),
		// The agent may overwrite the file at any time.
		'cache-control': 'private, no-cache'
	});
	for (const header of PASSED_ON) {
		const value = upstream.headers.get(header);
		if (value !== null) headers.set(header, value);
	}
	if (request.method === 'HEAD') {
		await upstream.body?.cancel();
		return new Response(null, { status: upstream.status, headers });
	}
	return new Response(upstream.body, { status: upstream.status, headers });
};
