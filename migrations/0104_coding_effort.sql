-- The reasoning effort a coding task runs with, as the T3 model option it sets
-- ({"id":"reasoningEffort","value":"high"}; the id differs per provider).
-- NULL leaves it to the model's own default.
--
-- Rollback: ALTER TABLE coding_conversations DROP COLUMN effort;
ALTER TABLE coding_conversations ADD COLUMN effort TEXT;
