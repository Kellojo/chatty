-- Image URLs a user's tools returned (a fetched page's images and og:image, web search
-- thumbnails). /api/image proxies only these, so model output can show them without a
-- click: they were fixed before the model wrote anything, so it can't have encoded chat
-- data into them, while a URL the model made up is never fetched.
-- url_hash is the hex SHA-256 of the normalized URL (http(s), no credentials or fragment;
-- see normalizeImageUrl in image-url.ts); exact URLs only, no host-wide allow.
-- Rows not seen for 90 days are purged by the daily jobs.
--
-- Rollback: DROP TABLE tool_images;
CREATE TABLE tool_images (
	user_id TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
	url_hash TEXT NOT NULL,
	seen_at INTEGER NOT NULL,
	PRIMARY KEY (user_id, url_hash)
);
CREATE INDEX idx_tool_images_seen_at ON tool_images (seen_at);
