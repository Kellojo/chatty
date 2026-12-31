-- Makes conversation search answer from indexes alone.
--
-- `prefix` keeps ready-made lists for the first letters of a word: search matches
-- prefixes as you type, and "a*" otherwise merges the list of every word with an "a".
-- FTS5 can't add it in place, so the table is recreated (its triggers stay: they name
-- the table, not its options) and filled from messages again.
--
-- Rollback: recreate messages_fts as in 0062, then DROP INDEX idx_messages_search.
DROP TABLE messages_fts;
CREATE VIRTUAL TABLE messages_fts USING fts5(
  conversation_id UNINDEXED,
  content_text,
  content='messages',
  content_rowid='rowid',
  prefix='1 2 3',
  tokenize = 'porter unicode61 remove_diacritics 2'
);
INSERT INTO messages_fts(messages_fts) VALUES ('rebuild');

-- A conversation's messages as a tree, without reading the (large) messages themselves.
CREATE INDEX idx_messages_search ON messages(conversation_id, id, parent_id, role);
