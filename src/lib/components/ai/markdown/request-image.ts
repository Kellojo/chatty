import { IMAGE_PROXY_PATH } from './image-url.js';

/**
 * Asks the server to let the image proxy load `url`, because the user clicked to see it.
 * Resolves false when that failed. Then show `proxiedImageUrl(url)`: the page itself never
 * contacts the image's host (the CSP forbids it).
 */
export async function requestImage(url: string): Promise<boolean> {
	try {
		const res = await fetch(IMAGE_PROXY_PATH, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ url })
		});
		return res.ok;
	} catch {
		return false;
	}
}
