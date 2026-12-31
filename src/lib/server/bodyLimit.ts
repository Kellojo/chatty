import type { Handle } from '@sveltejs/kit/hooks';

/** Sign-in and OAuth requests are a few KB at most. */
export const MAX_PUBLIC_BODY_BYTES = 64 * 1024;

/** Endpoints that read a body before knowing who sent it. */
const PUBLIC_PREFIXES = ['/api/auth/', '/api/oauth/'];

/**
 * Keeps anonymous callers from filling the server's memory: BODY_SIZE_LIMIT is large enough
 * for attachments, and these endpoints buffer the whole body before any check. Node never
 * reads past `Content-Length`, so a body has to declare one here.
 */
export const bodyLimitHandle: Handle = ({ event, resolve }) => {
	const { request, url } = event;
	if (!PUBLIC_PREFIXES.some((prefix) => url.pathname.startsWith(prefix))) return resolve(event);
	const length = request.headers.get('content-length');
	if (length === null && request.headers.has('transfer-encoding')) {
		return new Response('Content-Length is required', { status: 411 });
	}
	if (Number(length ?? 0) > MAX_PUBLIC_BODY_BYTES) {
		return new Response('Request body is too large', { status: 413 });
	}
	return resolve(event);
};
