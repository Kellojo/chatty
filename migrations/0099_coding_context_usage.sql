-- How full a coding agent's context is, as its T3 thread last reported
-- (see contextUsage in src/lib/server/t3/projection.ts). NULL until reported;
-- context_length is NULL when the window size isn't known.
ALTER TABLE coding_conversations ADD COLUMN context_tokens INTEGER;
ALTER TABLE coding_conversations ADD COLUMN context_length INTEGER;
