import { normalizeImageUrl } from '$lib/components/ai/markdown/image-url.js';
import type { Db } from '../db/index.js';
import { isToolImage } from '../db/repo/tool-images.js';
import { getTrustedImageHosts } from '../db/repo/user-settings.js';
import { fetchRemoteImage, type RemoteImage } from './remote-image.js';

export interface ImageAccess {
	/** The normalized URL to fetch. */
	url: string;
	/** Allowed only because its host is trusted: a redirect off that host is refused. */
	sameHost: boolean;
}

/**
 * Whether Chatty may load a remote image for this user without a click: one of their tools
 * returned that exact URL, they clicked to load it before, or they trust its host. Null when it may not. Model output can carry
 * chat data in a URL, so anything else must never be contacted (see image-url.ts).
 */
export function remoteImageAccess(db: Db, userId: string, src: unknown): ImageAccess | null {
	const url = normalizeImageUrl(src);
	if (!url) return null;
	if (isToolImage(db, userId, url)) return { url, sameHost: false };
	return getTrustedImageHosts(db, userId).includes(new URL(url).hostname)
		? { url, sameHost: true }
		: null;
}

/** Fetches a remote image if this user's rules allow it; null when refused or it failed. */
export async function fetchAllowedImage(
	db: Db,
	userId: string,
	src: unknown
): Promise<RemoteImage | null> {
	const access = remoteImageAccess(db, userId, src);
	return access && fetchRemoteImage(access.url, { sameHost: access.sameHost });
}
