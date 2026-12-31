-- Paperless-ngx, read-only. Each user connects their own Paperless account with an API
-- token (encrypted by the app secret).
--   base_url  the address the user opens Paperless at, also used for document links
--   private   1: its documents are private data, so only trusted turns get the tools
--
-- The `paperless` MCP server is only offered to users who connected an account.
--
-- Rollback: DROP TABLE paperless_accounts;
--           DELETE FROM mcp_servers WHERE id = 'builtin-paperless';
CREATE TABLE paperless_accounts (
	user_id TEXT PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
	base_url TEXT NOT NULL,
	token_enc TEXT NOT NULL,
	private INTEGER NOT NULL DEFAULT 0,
	updated_at INTEGER NOT NULL
);

INSERT OR IGNORE INTO mcp_servers (id, name, transport, builtin, enabled)
VALUES ('builtin-paperless', 'paperless', 'builtin', 1, 1);
