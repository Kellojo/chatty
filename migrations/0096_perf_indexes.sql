-- Indexes for the usage pages and attachment cleanup, found in a performance review.
--
-- Every non-admin usage query (stats, daily counts, top models, provider spend, first
-- request) filters on user_id plus a started_at range. With started_at in the index the
-- range is an index seek instead of a walk over all of the user's rows. It replaces the
-- single-column index from 0013, which is its prefix.
CREATE INDEX IF NOT EXISTS idx_proxy_requests_user_started ON proxy_requests(user_id, started_at);
DROP INDEX IF EXISTS idx_proxy_requests_user_id;

-- The per-day request and per-day model charts group a started_at range by day, status
-- and requested model; this index covers both rollups so they never touch the table.
-- It replaces the single-column started_at index from 0013 (its prefix; SQLite walks
-- it backwards for ORDER BY started_at DESC).
CREATE INDEX IF NOT EXISTS idx_proxy_requests_started_model_status ON proxy_requests(started_at, requested_model, status);
DROP INDEX IF EXISTS idx_proxy_requests_started_at;

-- Deleting a branch or conversation checks whether another message still uses a file.
CREATE INDEX IF NOT EXISTS idx_attachments_path ON attachments(path);

-- Rollback:
--   DROP INDEX idx_proxy_requests_user_started;
--   CREATE INDEX idx_proxy_requests_user_id ON proxy_requests (user_id);
--   DROP INDEX idx_proxy_requests_started_model_status;
--   CREATE INDEX idx_proxy_requests_started_at ON proxy_requests (started_at DESC);
--   DROP INDEX idx_attachments_path;
