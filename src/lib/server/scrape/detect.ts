// Decides when a plain fetch fell short and a page is worth rendering in a browser.
// Pure functions over the response, so saved pages can be tested without a network.

/** Why `fetch` rendered a page: shown to the model in the result's first line. */
export type RenderReason = 'blocked' | 'document' | 'shell' | 'requested';

/** Statuses bot walls answer with; a real 404 or 401 isn't worth a credit. */
const WALL_STATUSES = new Set([403, 429, 503]);

/** Bot checks and challenge pages: Cloudflare, Akamai, DataDome, PerimeterX, Imperva. */
const CHALLENGE =
	/<title>\s*(?:just a moment\.{3}|attention required!|access denied|pardon our interruption|are you a robot\??|please verify you are a human)\s*(?:\|[^<]*)?<\/title>|cf-chl-|_cf_chl_opt|captcha-delivery\.com|px-captcha|_incapsula_resource/i;

/**
 * A response a browser may get past: a bot wall's status, Cloudflare's challenge
 * header, or a challenge page served with any status.
 */
export function isBotWall(status: number, headers: Headers, body: string): boolean {
	if (headers.get('cf-mitigated')?.toLowerCase() === 'challenge') return true;
	if (WALL_STATUSES.has(status)) return true;
	return CHALLENGE.test(body.slice(0, 64 * 1024));
}

/** Documents the renderer converts to text; `fetch` can't read them itself. */
const DOCUMENT_TYPES = new Set([
	'application/pdf',
	'application/msword',
	'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
	'application/vnd.oasis.opendocument.text',
	'application/rtf'
]);

export const isDocumentType = (mime: string) => DOCUMENT_TYPES.has(mime);

/** Less visible text than this is a page that hasn't built itself yet. */
const SHELL_TEXT = 200;
/** Up to this much text, a page that says it needs JavaScript is believed. */
const NEEDS_JS_TEXT = 1500;
const NEEDS_JS =
	/(?:enable|activate|turn on|aktiviere|aktivieren Sie)\s+(?:your\s+)?javascript|javascript (?:is )?(?:required|disabled|needed)|requires javascript|ohne javascript/i;

/**
 * An app shell: next to no text but scripts that would fill it in, or a page
 * saying it needs JavaScript. `text` is the page's visible text.
 */
export function isAppShell(html: string, text: string): boolean {
	const length = text.trim().length;
	if (length < SHELL_TEXT && /<script\b/i.test(html)) return true;
	return length < NEEDS_JS_TEXT && NEEDS_JS.test(text);
}

/** Up to this much text, a page that loaded may still be missing what it's for. */
const THIN_TEXT = 800;

/**
 * A page that rendered something but may be missing content a browser would show:
 * very little text for a page that runs scripts. Gets a hint to the model, not a render.
 */
export function mayNeedBrowser(html: string, text: string): boolean {
	return text.trim().length < THIN_TEXT && /<script\b/i.test(html);
}

/**
 * Whether a URL may go to a third-party renderer: no credentials in it.
 * Whether its host is public is checked separately (it needs DNS).
 */
export function hasCredentials(url: URL): boolean {
	if (url.username || url.password) return true;
	for (const key of url.searchParams.keys()) {
		if (
			/^(?:token|access_token|id_token|auth|key|api_?key|apikey|secret|password|pass|sig|signature|session|sid|code|x-amz-signature|x-amz-credential)$/i.test(
				key
			)
		) {
			return true;
		}
	}
	return false;
}
