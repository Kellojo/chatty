-- Coding-mode projection (docs/canvas/PLAN.md §6.4): which html_render pages of a coding chat
-- were put on its canvas, so a page lands once however often the thread is replayed.
--
-- Rollback: DROP TABLE board_projections;

CREATE TABLE board_projections (
  board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  -- The html_render tool call id.
  render_id TEXT NOT NULL,
  -- The html item it became (or got a version of); NULL when it was left out (per-turn limit,
  -- too large).
  item_id TEXT,
  -- The coding turn's user message id (board_ops.turn_id).
  turn_id TEXT,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (board_id, render_id)
);
CREATE INDEX idx_board_projections_turn ON board_projections(board_id, turn_id);
