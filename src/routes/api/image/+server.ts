import { error } from '@sveltejs/kit';
import { normalizeImageUrl } from '$lib/components/ai/markdown/image-url.js';
import { getDb } from '$lib/server/db/index.js';
import { isToolImage } from '$lib/server/db/repo/tool-images.js';
import { getTrustedImageHosts } from '$lib/server/db/repo/user-settings.js';
import { untrustedFileHeaders } from '$lib/server/http/untrustedFile.js';
import { fetchRemoteImage } from '$lib/server/net/remote-image.js';
import type { RequestHandler } from './$types';

/**
 * A remote image one of the user's tools returned, so model output can show it
 * without a click (see image-url.ts).
 *
 * Only the exact URLs recorded from the user's own tool results are served:
 * they were fixed before the model wrote anything, so it can't have encoded
 * chat data into them, and a URL the model made up is never contacted. Raster
 * images only (no SVG), sniffed from their bytes and served sandboxed.
 * Failures are a bodyless 404, so the client falls back to click-to-load.
 *
 * Images on a host the user chose to trust (from an image's placeholder) are
 * served too. Those URLs may be the model's own, so the trust is the user's
 * call: only that host's operator could read what the URL carries, and a
 * redirect off the host is refused so it can't pass the URL on elsewhere.
 */
export const GET: RequestHandler = async ({ url, locals }) => {
	if (!locals.user) error(401, { message: 'Unauthorized' });
	const target = normalizeImageUrl(url.searchParams.get('url'));
	if (!target) return notFound();
	const db = getDb();
	const fromTool = isToolImage(db, locals.user.id, target);
	if (!fromTool && !getTrustedImageHosts(db, locals.user.id).includes(new URL(target).hostname)) {
		return notFound();
	}
	const image = await fetchRemoteImage(target, { sameHost: !fromTool });
	if (!image) return notFound();
	return new Response(new Uint8Array(image.body), {
		headers: {
			'content-type': image.type,
			'cache-control': 'private, max-age=86400',
			...untrustedFileHeaders(image.type)
		}
	});
};

function notFound(): Response {
	return new Response(null, { status: 404, headers: { 'cache-control': 'no-store' } });
}
