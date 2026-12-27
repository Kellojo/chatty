import { promisify } from 'node:util';
import { brotliCompress, constants, gzip } from 'node:zlib';
import type { Handle } from '@sveltejs/kit/hooks';

const brotliAsync = promisify(brotliCompress);
const gzipAsync = promisify(gzip);

/** Smaller bodies fit in a packet or two anyway. */
const MIN_BYTES = 1024;
/** Beyond this (exports, file downloads) buffering the body isn't worth it. */
const MAX_BYTES = 16 * 1024 * 1024;
const COMPRESSIBLE = /^(?:text\/(?!event-stream)|application\/(?:json|manifest\+json)\b)/i;

/** The best encoding the client accepts, or null. */
export function pickEncoding(accept: string | null): 'br' | 'gzip' | null {
	const accepted = new Set(
		(accept ?? '')
			.toLowerCase()
			.split(',')
			.map((entry) => entry.trim().split(/\s*;\s*/))
			.filter(([, q]) => !q || !/^q=0(?:\.0*)?$/.test(q))
			.map(([name]) => name)
	);
	return accepted.has('br') ? 'br' : accepted.has('gzip') ? 'gzip' : null;
}

/**
 * Compresses pages and JSON. adapter-node only does so for static files, and a page
 * with the sidebar is about 300 KB of HTML that shrinks to under 20. Streams (chat
 * replies, events) have no length up front and pass through untouched, as does
 * anything already encoded.
 */
export async function compressResponse(request: Request, response: Response): Promise<Response> {
	const { headers } = response;
	const length = Number(headers.get('content-length') ?? 0);
	if (
		response.status !== 200 ||
		!response.body ||
		request.method === 'HEAD' ||
		length < MIN_BYTES ||
		length > MAX_BYTES ||
		headers.has('content-encoding') ||
		headers.get('cache-control')?.includes('no-transform') ||
		!COMPRESSIBLE.test(headers.get('content-type') ?? '')
	)
		return response;

	const compressed = new Headers(headers);
	compressed.append('vary', 'accept-encoding');
	const encoding = pickEncoding(request.headers.get('accept-encoding'));
	if (!encoding) return new Response(response.body, { status: 200, headers: compressed });

	const body = Buffer.from(await response.arrayBuffer());
	const encoded =
		encoding === 'br'
			? await brotliAsync(body, {
					params: {
						// Close to gzip's speed at a better ratio; the default (11) is for static files.
						[constants.BROTLI_PARAM_QUALITY]: 4,
						[constants.BROTLI_PARAM_SIZE_HINT]: body.length
					}
				})
			: await gzipAsync(body);
	compressed.set('content-encoding', encoding);
	compressed.set('content-length', String(encoded.length));
	// Another encoding of the same content: only weakly the same entity.
	const etag = compressed.get('etag');
	if (etag && !etag.startsWith('W/')) compressed.set('etag', `W/${etag}`);
	return new Response(new Uint8Array(encoded), { status: 200, headers: compressed });
}

export const compressHandle: Handle = async ({ event, resolve }) =>
	compressResponse(event.request, await resolve(event));
