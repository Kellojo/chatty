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

cd "$HOME/projects"
exec "$@"
