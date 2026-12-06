import { sniffImageType } from './favicon.js';
import { readBodyLimited } from './readBody.js';
import { safeFetch } from './safeFetch.js';

/** Largest image /api/image passes on. */
export const MAX_REMOTE_IMAGE_BYTES = 8 * 1024 * 1024;
const TIMEOUT_MS = 10_000;
const USER_AGENT = 'ai-chat/0.1 (+https://localhost)';
/** Raster formats only: an SVG can carry scripts and links of its own. */
const RASTER_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/avif']);
/** Declared types that may still hold an image; anything else is skipped unread. */
const MAYBE_IMAGE = /^(?:image\/.+|application\/octet-stream|binary\/octet-stream|text\/plain)$/;

export interface RemoteImage {
	body: Buffer;
	type: string;
}

/**
 * Fetches a remote image for /api/image: through the SSRF guard (http(s) only, every
 * redirect hop re-checked and refused when it resolves to a private or reserved address),
 * without cookies or credentials, with a timeout and a size cap. Null unless the body
 * is a PNG, JPEG, WebP, GIF or AVIF by its magic bytes (the declared type isn't trusted).
 */
export async function fetchRemoteImage(url: string): Promise<RemoteImage | null> {
	let res: Response;
	try {
		res = await safeFetch(url, {
			headers: {
				accept: 'image/avif,image/webp,image/png,image/jpeg,image/gif;q=0.9,*/*;q=0.1',
				'user-agent': USER_AGENT
			},
			credentials: 'omit',
			referrerPolicy: 'no-referrer',
			signal: AbortSignal.timeout(TIMEOUT_MS)
		});
	} catch {
		return null;
	}
	const declared = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
	if (!res.ok || (declared && !MAYBE_IMAGE.test(declared))) {
		await res.body?.cancel().catch(() => {});
		return null;
	}
	try {
		const limited = await readBodyLimited(res, MAX_REMOTE_IMAGE_BYTES);
		if (limited.truncated || limited.body.length === 0) return null;
		const type = sniffImageType(limited.body);
		return type && RASTER_TYPES.has(type) ? { body: limited.body, type } : null;
	} catch {
		return null;
	}
}
