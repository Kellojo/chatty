import type { Handle } from '@sveltejs/kit/hooks';
import { config } from './config.js';

/**
 * Form posts from other apps' servers that must get through: OAuth token
 * exchange and revocation are form-encoded and arrive with no (or a foreign)
 * Origin. They use no cookies, so cross-site requests can't act as a user.
 */
const EXEMPT_PATHS = new Set(['/api/oauth/token', '/api/oauth/revoke', '/api/oauth/register']);

const FORM_TYPES = ['application/x-www-form-urlencoded', 'multipart/form-data', 'text/plain'];
const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function isFormContentType(request: Request): boolean {
	const type = request.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase() ?? '';
	return FORM_TYPES.includes(type);
}

/** Whether a browser sent this from another site's page (or an opaque one: "null"). */
function isForeignOrigin(request: Request, url: URL): boolean {
	const origin = request.headers.get('origin');
	if (origin === null || origin === url.origin) return false;
	// Without ORIGIN the server guesses its own scheme, so only the host can be compared.
	if (!config.ORIGIN && URL.canParse(origin)) return new URL(origin).host !== url.host;
	return true;
}

/**
 * Refuses requests another site's page makes with the user's cookies. SvelteKit's own check
 * is turned off in vite.config.ts (`csrf.trustedOrigins: ['*']`): it can't exempt the OAuth
 * endpoints above. SameSite cookies don't cover this alone, since every other app on a
 * subdomain of the same domain counts as the same site.
 *
 * - Browsers put `Origin` on every such request, so a foreign one is refused whatever the
 *   content type is (a body without one needs no CORS preflight either).
 * - Without `Origin` it isn't a current browser; form types stay refused, as in SvelteKit.
 * - A native form that posts to the API is refused even from Chatty itself: the app has
 *   none, so it would be HTML injected into a page.
 *
 * Requests with an `Authorization` header act as that key, and no page can add the header
 * cross-site without a preflight.
 */
export const csrfHandle: Handle = ({ event, resolve }) => {
	const { request, url } = event;
	if (!UNSAFE_METHODS.has(request.method) || EXEMPT_PATHS.has(url.pathname)) return resolve(event);
	const crossSite =
		!request.headers.has('authorization') &&
		(isForeignOrigin(request, url) ||
			(isFormContentType(request) && request.headers.get('origin') === null));
	const nativeForm =
		url.pathname.startsWith('/api/') && request.headers.get('sec-fetch-mode') === 'navigate';
	if (!crossSite && !nativeForm) return resolve(event);
	const message = crossSite
		? `Cross-site ${request.method} requests are forbidden`
		: 'Form submissions to the API are forbidden';
	return request.headers.get('accept') === 'application/json'
		? new Response(JSON.stringify({ message }), {
				status: 403,
				headers: { 'content-type': 'application/json' }
			})
		: new Response(message, { status: 403 });
};
