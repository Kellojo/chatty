-- Which OpenUI components (```openui fences) each assistant reply uses, for the
-- Usage → Widgets tab. Written when a reply's text settles (see
-- repo/widget-usage.ts), so client re-renders never count; a reply rewritten
-- later (retry, edit) replaces its rows, and deleting it removes them.
CREATE TABLE message_widget_usage (
	message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
	component TEXT NOT NULL,        -- component name as written, e.g. 'Weather'
	uses INTEGER NOT NULL,          -- calls of it that parsed and are reachable from root
	errors INTEGER NOT NULL,        -- parser validation errors against it (dropped or broken calls)
	PRIMARY KEY (message_id, component)
) WITHOUT ROWID;

-- Replies saved before this table existed, waiting to be scanned once at
-- startup (backfillWidgetUsage). Only replies that mention an openui fence.
CREATE TABLE message_widget_usage_backfill (
	message_id TEXT PRIMARY KEY REFERENCES messages(id) ON DELETE CASCADE
) WITHOUT ROWID;

INSERT INTO message_widget_usage_backfill (message_id)
SELECT id FROM messages
WHERE role = 'assistant' AND status != 'partial'
	AND (content_text LIKE '%```openui%' OR content_text LIKE '%~~~openui%');
