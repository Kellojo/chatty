# T3 Code's server (`t3 serve`, web UI on port 3773) with Claude Code as its
# agent, for running next to Chatty. See the README's "T3 Code" section.
#
# Claude Code isn't baked into the image, since the image is published
# publicly: docker-entrypoint.sh installs it with Anthropic's own installer on
# first start, into the /data volume, where it also updates itself.
FROM node:24-trixie-slim

ARG T3CODE_VERSION=0.1.17
# Gitea's CLI, which T3 Code uses for Gitea pull requests, issues and checks.
ARG GT_VERSION=2.3.0
ARG TARGETARCH

# Python for the agents' scripts and projects. Node and npm come with the base
# image; pnpm is Corepack's shim, so each project gets the pnpm version its
# packageManager field names, downloaded into ~/.cache on first use.
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl git openssh-client tini \
    python3 python3-pip python3-venv python-is-python3 \
 && rm -rf /var/lib/apt/lists/* \
 && corepack enable pnpm && rm -rf /tmp/*

# The official release build, verified against the release's SHA256SUMS.
RUN set -eu; \
    case "${TARGETARCH:-amd64}" in amd64) arch=x64 ;; arm64) arch=arm64 ;; *) echo "unsupported arch ${TARGETARCH}" >&2; exit 1 ;; esac; \
    base="https://github.com/pingdotgg/t3code/releases/download/v${T3CODE_VERSION}"; \
    archive="t3-${T3CODE_VERSION}-linux-${arch}.tar.gz"; \
    cd /tmp; \
    curl -fsSLO "${base}/${archive}"; \
    curl -fsSLO "${base}/SHA256SUMS"; \
    grep -E "[[:space:]]\*?${archive}\$" SHA256SUMS | sha256sum -c -; \
    mkdir -p /opt/t3; \
    tar -xzf "${archive}" -C /opt/t3 --strip-components=1; \
    ln -s /opt/t3/t3 /usr/local/bin/t3; \
    rm -rf /tmp/*

# gt from Gitea's download server, verified against its published checksum.
RUN set -eu; \
    case "${TARGETARCH:-amd64}" in amd64|arm64) arch=${TARGETARCH:-amd64} ;; *) echo "unsupported arch ${TARGETARCH}" >&2; exit 1 ;; esac; \
    file="gitea-cli-${GT_VERSION}-linux-${arch}"; \
    cd /tmp; \
    curl -fsSLO "https://dl.gitea.com/gitea-cli/${GT_VERSION}/${file}"; \
    curl -fsSLO "https://dl.gitea.com/gitea-cli/${GT_VERSION}/${file}.sha256"; \
    sha256sum -c "${file}.sha256"; \
    install -m 755 "${file}" /usr/local/bin/gt; \
    rm -rf /tmp/*

# Git asks git-credential-env for HTTPS logins: GH_TOKEN for github.com,
# GITEA_TOKEN for the Gitea server, straight from the environment.
COPY --chmod=755 git-credential-env /usr/local/bin/git-credential-env
RUN git config --system credential.helper env

# /data is the user's home: T3 Code's database, the Claude Code install and
# login, git credentials, and the projects in ~/projects. Login shells reset
# PATH in /etc/profile, so profile.d puts ~/.local/bin (where claude is) back.
# `npm install -g` also installs there, since /usr/local belongs to root.
RUN usermod --home /data --shell /bin/bash node && mkdir -p /data && chown node:node /data \
 && echo 'export PATH="$HOME/.local/bin:$PATH"' > /etc/profile.d/local-bin.sh
ENV HOME=/data \
    T3CODE_HOME=/data/.t3 \
    PATH=/data/.local/bin:$PATH \
    SHELL=/bin/bash \
    T3CODE_HOST=0.0.0.0 \
    T3CODE_PORT=3773 \
    T3CODE_TELEMETRY_ENABLED=false \
    COREPACK_ENABLE_DOWNLOAD_PROMPT=0 \
    NPM_CONFIG_PREFIX=/data/.local

COPY --chmod=755 docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
COPY add-chatty-mcp.mjs /usr/local/lib/t3code/add-chatty-mcp.mjs

VOLUME /data
WORKDIR /data
EXPOSE 3773
USER node
ENTRYPOINT ["/usr/bin/tini", "--", "docker-entrypoint.sh"]
CMD ["t3", "serve"]
