import { error } from '@sveltejs/kit';
import type { CodingAsset } from './assets.js';
import { CodingTaskError } from './tasks.js';

/** Runs a coding-task operation, turning CodingTaskError into an HTTP error. */
export async function codingRoute<T>(fn: () => Promise<T>): Promise<T> {
	try {
		return await fn();
	} catch (e) {
		if (e instanceof CodingTaskError) error(e.status, { message: e.message });
		throw e;
	}
}

/** Sends an image a step opened. */
export function stepImageResponse(image: CodingAsset): Response {
	return new Response(image.bytes as BodyInit, {
		headers: {
			'content-type': image.contentType,
			// What a step saw doesn't change, even if the agent overwrites the file later.
			'cache-control': 'private, max-age=86400, immutable',
			'x-content-type-options': 'nosniff',
			'content-security-policy': "default-src 'none'; sandbox"
		}
	});
}
