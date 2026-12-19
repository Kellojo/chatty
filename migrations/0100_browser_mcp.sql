-- The bundled `browser` MCP server: a real browser the model can drive, one
-- isolated context per chat. Only offered once BROWSER_WS_URL points at a
-- Playwright browser server (see the `browser` service in docker-compose.yml).
--
-- Rollback: DELETE FROM mcp_servers WHERE id = 'builtin-browser';
INSERT OR IGNORE INTO mcp_servers (id, name, transport, builtin, load_mode, enabled)
VALUES ('builtin-browser', 'browser', 'builtin', 1, 'deferred', 1);
