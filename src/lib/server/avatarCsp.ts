import type { Handle } from '@sveltejs/kit/hooks';
import { OSM_TILE_ORIGIN } from '$lib/map-tiles.js';

/** `csp` with the site of `avatar` allowed as an image source; unchanged when it isn't an https URL. */
export function allowAvatar(csp: string, avatar: string | null | undefined): string {
	if (!avatar || !URL.canParse(avatar)) return csp;
	const { protocol, origin } = new URL(avatar);
	return protocol === 'https:'
		? csp.replace(OSM_TILE_ORIGIN, () => `${OSM_TILE_ORIGIN} ${origin}`)
		: csp;
}

/**
 * Lets pages show the signed-in user's profile picture, which the OIDC provider hosts. The
 * app's CSP is fixed at build time and allows no other image hosts (see vite.config.ts).
 */
export const avatarCspHandle: Handle = async ({ event, resolve }) => {
	const response = await resolve(event);
	const csp = response.headers.get('content-security-policy');
	const allowed = csp && allowAvatar(csp, event.locals.user?.image);
	if (allowed && allowed !== csp) response.headers.set('content-security-policy', allowed);
	return response;
};
