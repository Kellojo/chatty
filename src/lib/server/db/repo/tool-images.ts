import { createHash } from 'node:crypto';
import { normalizeImageUrl } from '$lib/components/ai/markdown/image-url.js';
import type { Db } from '../index.js';

/** Recorded images not seen again for this long are purged by the daily jobs. */
export const TOOL_IMAGE_TTL_MS = 90 * 24 * 60 * 60_000;

const hashOf = (normalized: string) => createHash('sha256').update(normalized).digest('hex');

/**
 * Records (or refreshes) image URLs one of the user's tools returned, or the
 * user clicked to load, so /api/image may serve them. Non-http(s) and over-long URLs are skipped.
 * Returns how many were recorded.
 */
export function rememberToolImages(
	db: Db,
	userId: string,
	urls: Iterable<string | null | undefined>,
	at = Date.now()
): number {
	const hashes = new Set<string>();
	for (const url of urls) {
		const normalized = normalizeImageUrl(url);
		if (normalized) hashes.add(hashOf(normalized));
	}
	if (hashes.size === 0) return 0;
	const insert = db.prepare(
		`INSERT INTO tool_images (user_id, url_hash, seen_at) VALUES (?, ?, ?)
		 ON CONFLICT (user_id, url_hash) DO UPDATE SET seen_at = excluded.seen_at`
	);
	db.transaction(() => {
		for (const hash of hashes) insert.run(userId, hash, at);
	})();
	return hashes.size;
}

/** Whether `url` (normalized) is an image one of the user's tools returned. */
export function isToolImage(db: Db, userId: string, url: string): boolean {
	const normalized = normalizeImageUrl(url);
	if (!normalized) return false;
	return !!db
		.prepare('SELECT 1 FROM tool_images WHERE user_id = ? AND url_hash = ?')
		.get(userId, hashOf(normalized));
}

/** Removes images last seen before `before` (ms); returns how many. */
export function purgeToolImages(db: Db, before: number): number {
	return db.prepare('DELETE FROM tool_images WHERE seen_at < ?').run(before).changes;
}
