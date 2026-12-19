-- Extra facts about a message that aren't part of its content, as JSON. Today: the canvas
-- selection a user message was sent with ({"board":{"selected":2,"labels":[...]}}, see
-- docs/canvas/PLAN.md §6.2), shown as "with 2 selected" under the message. NULL when there are none.
--
-- Rollback: ALTER TABLE messages DROP COLUMN metadata_json;
ALTER TABLE messages ADD COLUMN metadata_json TEXT;
