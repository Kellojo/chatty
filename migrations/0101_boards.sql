-- Canvas boards (docs/canvas/PLAN.md §4). A board is a view of one conversation: items the user
-- and the AI place on it, HTML item versions, an op log for undoing an AI turn, and comments.
--
-- Rollback: DROP TABLE board_comments; DROP TABLE board_ops; DROP TABLE board_item_versions;
-- DROP TABLE board_items; DROP TABLE boards; DELETE FROM mcp_servers WHERE id = 'builtin-board';

CREATE TABLE boards (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL UNIQUE REFERENCES conversations(id) ON DELETE CASCADE,
  -- Bumped once per applyOps call; board.updated carries it.
  version INTEGER NOT NULL DEFAULT 0,
  preset TEXT NOT NULL DEFAULT 'blank',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE board_items (
  -- Internal row id. `id` is the short, per-board id the canvas and the model use ("n1").
  uid TEXT PRIMARY KEY,
  board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('note','text','image','html','markdown','link','frame',
                                     'arrow','map','place','drawing')),
  -- Frame membership; integrity is enforced by applyOps (soft deletes rule out a plain FK).
  parent_id TEXT,
  x REAL NOT NULL,
  y REAL NOT NULL,
  w REAL NOT NULL,
  h REAL NOT NULL,
  rotation REAL NOT NULL DEFAULT 0,
  -- Stacking order: new = max + 1.
  z REAL NOT NULL,
  props TEXT NOT NULL DEFAULT '{}',
  current_version_id TEXT,
  created_by TEXT NOT NULL CHECK (created_by IN ('user','ai')),
  -- Display only (the "AI" badge): set by AI ops, cleared by any user op on the item.
  ai_turn_id TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  deleted_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX idx_board_items_id ON board_items(board_id, id);
CREATE INDEX idx_board_items_live ON board_items(board_id) WHERE deleted_at IS NULL;

CREATE TABLE board_item_versions (
  id TEXT PRIMARY KEY,
  item_uid TEXT NOT NULL REFERENCES board_items(uid) ON DELETE CASCADE,
  n INTEGER NOT NULL,
  summary TEXT,
  content TEXT NOT NULL,
  snapshot_attachment_id TEXT,
  created_by TEXT NOT NULL CHECK (created_by IN ('user','ai')),
  message_id TEXT,
  created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX idx_board_item_versions_n ON board_item_versions(item_uid, n);

-- Append-only log. turn_id = the user message an AI turn answers (NULL for user ops).
CREATE TABLE board_ops (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  turn_id TEXT,
  kind TEXT NOT NULL DEFAULT 'item' CHECK (kind IN ('item','comment')),
  item_id TEXT,
  comment_id TEXT,
  -- Row JSON before/after (NULL before = created, NULL after = deleted). HTML content is never
  -- copied here, only current_version_id.
  before TEXT,
  after TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_board_ops_turn ON board_ops(board_id, turn_id) WHERE turn_id IS NOT NULL;

CREATE TABLE board_comments (
  id TEXT PRIMARY KEY,
  board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  thread_id TEXT NOT NULL,
  -- Items are soft-deleted, so this only fires on the hard purge.
  item_uid TEXT REFERENCES board_items(uid) ON DELETE SET NULL,
  x REAL,
  y REAL,
  author TEXT NOT NULL CHECK (author IN ('user','ai')),
  body TEXT NOT NULL,
  resolved_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_board_comments_board ON board_comments(board_id);

-- Server names are unique: a user-added server already called "board" is renamed.
UPDATE mcp_servers SET name = 'board-custom' WHERE name = 'board' AND builtin = 0;
INSERT OR IGNORE INTO mcp_servers (id, name, transport, builtin, load_mode, enabled)
VALUES ('builtin-board', 'board', 'builtin', 1, 'always', 1);
