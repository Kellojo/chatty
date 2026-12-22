-- Covering indexes for queries that ran on every page load or read whole tables.
--
-- Rollback:
--   DROP INDEX idx_messages_replies;
--   DROP INDEX idx_proxy_requests_facets;
--   DROP INDEX idx_proxy_requests_started_status;
--   CREATE INDEX idx_proxy_requests_user_id ON proxy_requests (user_id);
--   CREATE INDEX idx_proxy_requests_started_at ON proxy_requests (started_at DESC);

-- The sidebar's unread check (listUnreadChats): the newest reply of each chat.
CREATE INDEX idx_messages_replies ON messages(conversation_id, created_at, status)
	WHERE role = 'assistant';

-- The request list's filter options (proxyRequestFilterOptions). Also serves lookups by user.
CREATE INDEX idx_proxy_requests_facets
	ON proxy_requests(user_id, api_key_id, provider_id, requested_model, endpoint);
DROP INDEX idx_proxy_requests_user_id;

-- Requests per day by status (proxyRequestDailyCounts). Also serves the order by start time.
CREATE INDEX idx_proxy_requests_started_status ON proxy_requests(started_at DESC, status);
DROP INDEX idx_proxy_requests_started_at;
