#!/bin/sh
set -eu

mkdir -p "$HOME/projects"

# Install Claude Code into the volume on first start. Anthropic's installer
# verifies the download; afterwards Claude Code keeps itself up to date there.
# A failed install doesn't stop the server: T3 Code then shows Claude as
# unavailable, and the next start tries again.
if ! command -v claude >/dev/null 2>&1; then
  echo "Installing Claude Code (${CLAUDE_CODE_VERSION:-stable})..."
  if ! curl -fsSL https://claude.ai/install.sh | bash -s -- "${CLAUDE_CODE_VERSION:-stable}"; then
    echo "Claude Code install failed; continuing without it." >&2
  fi
fi

# Compose passes optional variables as empty strings; drop those, so T3 Code,
# gt and the agents see them as not set rather than as an empty token.
for name in CLAUDE_CODE_OAUTH_TOKEN GH_TOKEN GITEA_TOKEN GITEA_CLI_HOST CHATTY_API_KEY; do
  eval "[ -n \"\${$name:-}\" ] || unset $name"
done

# Commit author for agents' commits.
[ -n "${GIT_USER_NAME:-}" ] && git config --global user.name "$GIT_USER_NAME"
[ -n "${GIT_USER_EMAIL:-}" ] && git config --global user.email "$GIT_USER_EMAIL"

# Chatty's MCP servers for every agent session, when Chatty gave us a key.
if [ -n "${CHATTY_API_KEY:-}" ]; then
  node /usr/local/lib/t3code/add-chatty-mcp.mjs || echo "Could not add Chatty's MCP server." >&2
fi

cd "$HOME/projects"
exec "$@"
