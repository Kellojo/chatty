-- The view a conversation with a canvas was last left on; opening the chat goes back to it.
-- Existing boards keep opening on the canvas until the user switches.
--
-- Rollback: ALTER TABLE boards DROP COLUMN last_view;

ALTER TABLE boards ADD COLUMN last_view TEXT NOT NULL DEFAULT 'canvas'
  CHECK (last_view IN ('chat', 'canvas'));
