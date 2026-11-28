-- Automatic privacy checks of chat messages: a public chat whose message or
-- reply looks like private data is made private (see privacy/chat-check.ts).
--
-- Which message texts were checked, by the hash of what was read (the message
-- plus its context), so a regenerate or retry doesn't pay for the check again
-- while a re-send with new text is checked anew. Failed checks aren't recorded.
CREATE TABLE message_privacy_checks (
	message_id TEXT PRIMARY KEY REFERENCES messages(id) ON DELETE CASCADE,
	content_hash TEXT NOT NULL,
	labels TEXT NOT NULL,           -- JSON array of labels found, [] for none
	checked_at INTEGER NOT NULL
);

-- 1: the chat was made private by the check, not by a person or a tool.
ALTER TABLE conversations ADD COLUMN private_auto INTEGER NOT NULL DEFAULT 0;
-- Why the check made it private, e.g. "Marked private automatically: looks like health".
ALTER TABLE conversations ADD COLUMN private_reason TEXT;
-- Set when a person made an automatically marked chat public again: the check
-- leaves the chat alone from then on. Cleared when it is made private by hand.
ALTER TABLE conversations ADD COLUMN private_dismissed_at INTEGER;
