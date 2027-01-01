# Chatty

Self-hosted AI chat with multi-agent workflows, MCP tools, memory, and an OpenAI-compatible proxy. Built with SvelteKit 2 + Svelte 5, Tailwind 4, better-sqlite3, better-auth, and the Vercel AI SDK.

## Features

- Chat with LLMs (OpenAI, Anthropic, LM Studio, OpenRouter, and more via the Vercel AI SDK)
- Multi-step **agent runs** with tool use (MCP servers, code execution, file system, web fetch)
- **Memory** with full-text search for long-term context
- **Skills** system to extend agent capabilities
- **Workspaces** — per-agent sandboxed directories
- **OpenAI-compatible proxy** (`/v1/chat/completions`, `/v1/audio/transcriptions`, `/v1/audio/speech`) for external tools
- **Voice**: dictate messages and have replies read aloud, with a speech-to-text / text-to-speech model or the browser's built-in voice
- **MCP gateway** (`/api/mcp`) — use Chatty's tools (memory, past chats, skills, agents, …) from Claude Code, Codex or OpenCode
- Auth via better-auth: password, OIDC, or OIDC-only mode
- PWA support

## Quick start (Docker Compose)

```yaml
services:
  app:
    image: ghcr.io/kellojo/chatty:latest
    container_name: chatty
    restart: unless-stopped
    environment:
      APP_SECRET: ${CHATTY_APP_SECRET}
      TZ: Europe/Berlin
      ORIGIN: https://ai.example.com
      #ENABLE_SIGNUP: false
      #ENABLE_PASSWORD_LOGIN: false
      #OIDC_ONLY: true
      #OIDC_ISSUER: https://auth.example.com
      #OIDC_CLIENT_ID: ${CHATTY_CLIENT_ID}
      #OIDC_CLIENT_SECRET: ${CHATTY_CLIENT_SECRET}
      #OIDC_SCOPES: openid profile email
    volumes:
      - ./data:/data
      - ./memory:/memory
      - ./documents:/documents
      - ./workspaces:/workspaces
      - ./skills:/skills
    # Only needed with the browser below: its private network.
    networks: [default, browser]

  # Optional: PII detector for the private data check (English and German).
  # Connect http://presidio:3000 in Settings → Services, or set PRESIDIO_URL.
  presidio:
    image: ghcr.io/kellojo/chatty-presidio:latest
    container_name: chatty-presidio
    restart: unless-stopped

  # Optional: a real browser for the browser tools, with a live preview in the chat.
  # Also set BROWSER_WS_URL: ws://browser:3000/ for the app. See "Browser" below.
  browser:
    image: ghcr.io/kellojo/chatty-browser:latest
    container_name: chatty-browser
    restart: unless-stopped
    networks: [browser]
    environment:
      BROWSER_PROXY: http://app:3130
      HOME: /tmp
    shm_size: 1gb
    mem_limit: 1536m
    read_only: true
    tmpfs: ['/tmp']

  # Optional: T3 Code with Claude Code, for coding sessions in the browser.
  # See "T3 Code with Claude Code" below for the token and signing in.
  t3code:
    image: ghcr.io/kellojo/chatty-t3code:latest
    container_name: chatty-t3code
    hostname: t3code
    restart: unless-stopped
    ports:
      - '127.0.0.1:3773:3773' # plain HTTP: put HTTPS in front to reach it from elsewhere
    environment:
      CLAUDE_CODE_OAUTH_TOKEN: ${CLAUDE_CODE_OAUTH_TOKEN}
      #GH_TOKEN: ${GH_TOKEN}
      #GITEA_TOKEN: ${GITEA_TOKEN}
      #GITEA_CLI_HOST: https://git.example.com
      #CHATTY_API_KEY: ${CHATTY_T3CODE_API_KEY}
    volumes:
      - ./t3code:/data

networks:
  browser:
    internal: true # no route out: the browser only reaches the web through Chatty
```

> **Note:** The image already points `DATABASE_PATH` and the `*_VOLUME` variables at `/data`, `/memory`, `/skills`, `/documents` and `/workspaces`, so you only need to set them to use different paths. `APP_SECRET` must be at least 16 characters. `OIDC_ONLY=true` requires all three `OIDC_*` variables.

## Environment variables

| Variable                        | Default                | Description                                                                                      |
| ------------------------------- | ---------------------- | ------------------------------------------------------------------------------------------------ |
| `DATABASE_PATH`                 | `./data/ai-chat.db`    | SQLite database path (Docker image: `/data/ai-chat.db`)                                          |
| `MEMORY_VOLUME`                 | `./memory`             | Memory storage directory (Docker image: `/memory`)                                               |
| `SKILLS_VOLUME`                 | `./skills`             | Skills directory (Docker image: `/skills`)                                                       |
| `DOCUMENTS_VOLUME`              | `./documents`          | Documents directory (Docker image: `/documents`)                                                 |
| `WORKSPACES_VOLUME`             | `./workspaces`         | Agent workspaces directory (Docker image: `/workspaces`)                                         |
| `APP_SECRET`                    | —                      | Secret for session encryption (min 16 chars)                                                     |
| `TZ`                            | `UTC`                  | Timezone                                                                                         |
| `ORIGIN`                        | —                      | Public origin URL (e.g. `https://chat.example.com`)                                              |
| `PORT`                          | `3000`                 | Server port                                                                                      |
| `ENABLE_SIGNUP`                 | `true`                 | Allow registration with a password (OIDC sign-ins create their account either way)               |
| `ENABLE_PASSWORD_LOGIN`         | `true`                 | Allow password login                                                                             |
| `OIDC_ONLY`                     | `false`                | Disable password login, require OIDC                                                             |
| `OIDC_ISSUER`                   | —                      | OIDC issuer URL                                                                                  |
| `OIDC_CLIENT_ID`                | —                      | OIDC client ID                                                                                   |
| `OIDC_CLIENT_SECRET`            | —                      | OIDC client secret                                                                               |
| `OIDC_SCOPES`                   | `openid profile email` | OIDC scopes                                                                                      |
| `AGENT_MAX_STEPS`               | `25`                   | Max model steps (tool rounds + final answer) per reply or run, unless set per chat               |
| `MAX_ATTACHMENT_SIZE_MB`        | `50`                   | Max upload size                                                                                  |
| `WORKSPACE_GC_DAYS`             | `30`                   | Days before workspace cleanup                                                                    |
| `CONVERSATION_AUTO_SETTLE_DAYS` | `7`                    | Idle days before a chat is auto-settled (hidden from sidebar); `0` disables                      |
| `AGENT_QUESTION_TTL_DAYS`       | `7`                    | Days before an agent's unanswered question is dismissed; `0` disables                            |
| `AGENT_RUN_CHAT_RETENTION_DAYS` | `30`                   | Days before settled agent-run chats you never replied to are deleted; `0` disables               |
| `ALLOW_PRIVATE_NETWORK_FETCH`   | `false`                | Let agent fetch tools and the image proxy reach localhost, LAN and metadata addresses            |
| `AUTO_PROMOTE_FIRST_USER`       | `true`                 | First user becomes admin                                                                         |
| `ARTIFICIAL_ANALYSIS_API_KEY`   | —                      | Key for model Intelligence Index scores; overrides the key saved in Settings → Services          |
| `SEARXNG_URL`                   | —                      | SearXNG URL for the `web_search` tool; overrides the one saved in Settings → Services            |
| `BRAVE_SEARCH_API_KEY`          | —                      | Brave Search API key for `web_search`; overrides the key saved in Settings → Services            |
| `PERPLEXITY_API_KEY`            | —                      | Perplexity API key for `web_search`; overrides the key saved in Settings → Services              |
| `GOOGLE_MAPS_API_KEY`           | —                      | Google Maps Platform key for `search_places` and map tiles; overrides Settings → Services        |
| `FIRECRAWL_API_KEY`             | —                      | Firecrawl key for loading pages `fetch` can't read alone; overrides Settings → Services          |
| `FIRECRAWL_API_URL`             | Firecrawl's cloud      | Base URL of a self-hosted Firecrawl instance (no key needed if it runs without auth)             |
| `PRESIDIO_URL`                  | —                      | Presidio analyzer URL for the private data check; overrides the one saved in Settings → Services |
| `BROWSER_WS_URL`                | —                      | Playwright browser server for the browser tools (see [Browser](#browser)); unset hides them      |
| `BROWSER_PROXY_HOST`            | found automatically    | Address the browser's egress proxy listens on: Chatty's on the browser's network, or loopback    |
| `BROWSER_PROXY_PORT`            | `3130`                 | Port of the browser's egress proxy                                                               |
| `BROWSER_ALLOWED_PORTS`         | `80,443,8080,8443`     | Ports the browser may connect to (any with `ALLOW_PRIVATE_NETWORK_FETCH`)                        |
| `BROWSER_MAX_SESSIONS`          | `4`                    | Chats with an open browser at once, across all users                                             |
| `BROWSER_MAX_SESSIONS_PER_USER` | `2`                    | Chats with an open browser at once, per user                                                     |

Model Intelligence Index scores come from [Artificial Analysis](https://artificialanalysis.ai) (free API key, 100 requests a day). Save the key in **Settings → Services**, where it is stored encrypted, or set `ARTIFICIAL_ANALYSIS_API_KEY`. Scores are fetched only when you save the key, sync a provider's models (at most once an hour) or click Refresh; nothing runs in the background. A refresh costs 2–3 requests.

### Web search

Models get a `web_search` tool (web results, or news with `type: "news"`) once a search provider is configured in **Settings → Services**; without one, the tool isn't offered at all. Three providers are supported:

- **SearXNG**: a self-hosted metasearch engine. Enter its base URL (e.g. `http://searxng:8080`) or set `SEARXNG_URL`. Since the admin configures it, it may be on localhost or a private network without `ALLOW_PRIVATE_NETWORK_FETCH`; only link-local/metadata addresses are refused. Chatty talks to its JSON API, which SearXNG disables by default: add `json` to `search.formats` in its `settings.yml`, otherwise saving fails with HTTP 403. SearXNG also enables the `search_places` tool through its map engines (OpenStreetMap, Photon), searched by name, e.g. "ramen" in "lisbon portugal": addresses, opening hours, phone numbers and coordinates, but no ratings. Keep at least the `openstreetmap` engine enabled.
- **Brave Search API**: save an [API key](https://api-dashboard.search.brave.com/app/keys) (stored encrypted) or set `BRAVE_SEARCH_API_KEY`. Brave also adds a `search_places` tool (restaurants, shops, sights… with address, rating, opening hours and coordinates) via its Place Search API, which is part of the Search plan. It also searches around coordinates. With both configured, place search uses Brave and falls back to SearXNG when Brave fails or finds nothing.
- **Perplexity Search API**: save an [API key](https://www.perplexity.ai/account/api/keys) (stored encrypted) or set `PERPLEXITY_API_KEY`. It returns ranked web results, not generated answers, and has no news search, so news searches use the other providers.

Each is checked with a test search before it's saved, and env vars override what's saved in the app. Results come back as the same source cards as `fetch`, so citations look alike.

With several providers connected, **Settings → Services → Web search** picks how a search uses them, and shows the resulting order:

- **Combined** (default): every provider is searched at once and the results are merged into one list, de-duplicated by URL and ranked so pages that several providers found come first. Each result notes which providers found it. A round waits at most 10 s, and once one provider has found something the others get 3 s more; providers that are too slow are left out of that answer.
- **Fallback**: one provider answers each search, starting with the one set with **Make default**; the next is only tried when it fails.

Paid APIs bill every search they take part in, so Combined costs more than Fallback. Set a provider to **Backup only** to search it only when no other provider answers (in Fallback, it's tried last). If every provider is Backup only, they're all searched normally.

The admin's sidebar warns when Brave or Perplexity refuses a search because its credits or monthly limit are used up, until a search works again. Neither offers a way to look up the balance, so a remaining number only shows for Brave plans with a monthly limit, as of the last search. Both are kept in memory and return with the next search after a restart.

A SearXNG sidecar for the compose file above:

```yaml
services:
  # app: … as above, plus SEARXNG_URL: http://searxng:8080
  searxng:
    image: searxng/searxng:latest
    container_name: searxng
    restart: unless-stopped
    environment:
      SEARXNG_SECRET: ${SEARXNG_SECRET}
    volumes:
      - ./searxng:/etc/searxng # settings.yml goes here
```

and at least this in `./searxng/settings.yml`:

```yaml
use_default_settings: true
server:
  limiter: false # only Chatty calls it, from inside the compose network
search:
  formats:
    - html
    - json
```

### Page rendering

The `fetch` tool reads pages with a plain request, which covers most sites, including ones built on the server like ticket shops. Connecting **Firecrawl** in **Settings → Services → Page rendering** (or setting `FIRECRAWL_API_KEY`) lets it load the rest in a real browser:

- **Bot walls**: a 403, 429 or 503 answer, or a Cloudflare/DataDome-style challenge page.
- **JavaScript apps**: pages with next to no text but scripts, or that say they need JavaScript.
- **Documents**: PDF and Word files come back as text instead of a pointer to `fs_curl`. At most the first 20 pages are read, since Firecrawl charges per page.
- **When the model asks**: `fetch` gets a `render` option. Pages that loaded but show little text end with a hint to use it.

Pages `fetch` reads fine never go to Firecrawl. A rendered page costs a credit (the free plan has 1,000 a month) and is kept for 10 minutes, so reading a long page in parts costs one. Rendered HTML goes through the same conversion as plain pages, so structured-data events and paging work alike. When rendering fails, for example with no credits left, `fetch` returns what the plain request got and says why. The URLs of rendered pages are sent to Firecrawl; private addresses and URLs with credentials in them never are. The key is checked against Firecrawl's credit balance before it's saved, which costs nothing, and the dialog and the admin's sidebar show the credits left. `FIRECRAWL_API_URL` points at a self-hosted instance instead (private addresses are allowed there, since it runs on your own network).

### Browser

With a browser server connected, models get browser tools: `browser_open`, `browser_snapshot`, `browser_find`, `browser_click`, `browser_type`, `browser_select`, `browser_press`, `browser_wait`, `browser_back`, `browser_tabs`, `browser_screenshot` and `browser_close`. They're for pages that have to be used rather than read (forms, apps that only work with clicks, checking how something looks); `fetch` stays the cheap way to read. Pages reach the model as accessibility snapshots with element refs, cut to about 12,000 characters, and screenshots are shown in the chat.

Add the `browser` service and its internal network to your compose file (see the [quick start](#quick-start-docker-compose); with this repository's `docker-compose.yml`, start it with `docker compose --profile browser up -d`), and set `BROWSER_WS_URL=ws://browser:3000/` for the app. The image is published as `ghcr.io/kellojo/chatty-browser` from `docker/browser` (Playwright's Chromium image, about 2 GB). Chatty's egress proxy listens on its own address on the browser's network, which it finds by itself, and the browser reaches it as `app`; set `BROWSER_PROXY_HOST` only if the app service has another name. Each chat gets its own browser context, so cookies and logins never cross chats or users; it closes after 5 idle minutes, and at most `BROWSER_MAX_SESSIONS` chats (`BROWSER_MAX_SESSIONS_PER_USER` per user) have one open at a time. Expect about 150 MB of memory for the browser plus 30–80 MB per open chat.

**Live preview.** Once a chat has used the browser, its menu has **Browser preview**, and on desktop a small picture-in-picture opens while the assistant is browsing. **Take control** lets you click and type in the page yourself, for example to sign in or solve a captcha; the assistant's browser tools wait until you release it. The browser runs with a window on a virtual display and in Chatty's time zone (`TZ`), like Chromium on a desktop, because many sites turn headless browsers away before you can sign in. Some check more than that (the network address, how new the visitor is) and may still refuse it; a check they show is yours to complete. Use **Take control** for passwords: what you type goes straight to the page, and password fields are masked (`••••••••`) in everything the model reads. A password you give the assistant in the chat goes to the model provider and stays in the chat history. Logins last only as long as the chat's browser (5 idle minutes).

**Downloads.** Files a page downloads, and PDFs it opens, are saved to `downloads/` in the chat's workspace (up to 100 MB each) with the assistant's next browser call, and it links them in its reply. If you download something yourself while in control, hand control back and tell the assistant to continue.

**Network.** The browser container is only on an internal Docker network, so it can't reach the internet, your LAN or cloud metadata directly. All its traffic goes through an egress proxy inside Chatty, which applies the same rules as `fetch`: public addresses only, on the ports in `BROWSER_ALLOWED_PORTS`. `ALLOW_PRIVATE_NETWORK_FETCH` opens the LAN and every port to the browser too, but link-local and metadata addresses, Chatty's own ports and the browser server stay blocked. WebRTC is limited to the proxy, so it can't send UDP around it. The tools only open `http` and `https` URLs, and they can't run scripts in the page. Page content can still try to steer the model (prompt injection), as with `fetch`.

**Development.** Run the browser with `BROWSER_PROXY=http://127.0.0.1:3130 PORT=3555 HOST=127.0.0.1 node docker/browser/server.mjs` (after `pnpm exec playwright install chromium`; outside Linux it runs headless unless `HEADLESS=0`, and on Linux it needs Xvfb or a `DISPLAY`) and set `BROWSER_WS_URL=ws://127.0.0.1:3555/`. The browser then runs on your machine without the internal network, so the proxy only guards what the browser routes through it. The browser server runs with fixed launch options (proxy, WebRTC limited to the proxy), so a page can't start a browser of its own through it; its Playwright version must match Chatty's `playwright-core` exactly. Chromium runs without its own sandbox, as is usual in Docker: every chat's pages render in one browser in separate contexts, and the container is the boundary.

### Maps

Chat maps (the OpenUI `Map` component) show OpenStreetMap tiles by default. Connecting **Google Maps** in **Settings → Services → Maps** (or setting `GOOGLE_MAPS_API_KEY`) does two things:

- `search_places` asks Google first (then Brave, then SearXNG, when Google fails or finds nothing), with ratings, opening hours, a short summary, up to 3 photos and up to 3 reviews per place. Even without a web search provider, models get `search_places` then.
- Chat maps switch to Google map tiles, with the Google Maps logo and Google's copyright line, since Google's terms want its places shown on a Google map.

The key needs a Google Cloud project with billing, and both the **Places API (New)** and the **Map Tiles API** enabled; saving checks both. Restrict the key to those two APIs. Every request goes through Chatty, so the browser never sees the key, and tiles, photos and the copyright line only load for signed-in users (in private chats, only after **Show map**). Photos are served from `/api/maps/photo/…`, and only to the user whose search found them; Google's terms don't allow storing them, so the links live in memory for a week and stop working after a restart. Searches with reviews and photos are billed in Google's more expensive Places tiers, and each photo and tile is a request of its own; check Google's pricing and set quotas in the Cloud console.

## Deployment

**Run exactly one instance (one container / replica).** Chatty is not designed for horizontal scaling: active chat streams, agent run controllers (used to stop runs), the server-sent event bus, the agent scheduler and the daily/hourly background jobs all live in process memory, and the SQLite database sits on a local volume. A second instance would not see the other's streams or events, could not stop its runs, and would fire scheduled agents twice. When upgrading, stop the old container before starting the new one (e.g. a `Recreate` rollout strategy) rather than running both side by side.

Admins can add `stdio` MCP servers, which run the configured command inside the Chatty container/host. Such a command runs as Chatty itself: it can read the database and `APP_SECRET`, and so every stored password and token. Only add commands you trust.

**Other sites on your domain.** Chatty refuses requests that change something when they come from another origin, other subdomains of your domain included. Set `ORIGIN` to the exact address you open it at. Scripts and other apps should use an API key.

**What replies can load.** A reply can't make your browser contact another site by itself, since the address could carry chat data. Remote images go through Chatty, also after you click to load one, so SVGs and images on your local network don't show. The only direct loads are OpenStreetMap tiles, your own profile picture, and YouTube videos you play. Pages the assistant or a coding agent writes (canvas pages, HTML previews) have no network access: scripts, styles and images have to be inside the page, and pages that use a CDN or web fonts lose those parts.

### Suggested MCP servers

Settings → MCP servers lists services known to work with Chatty, such as Notion, Kiwi.com and Zapier. The list and its icons ship with Chatty (`src/lib/mcp-suggestions.ts`), so showing it contacts nobody; adding one creates an ordinary server. They are run by third parties, who can change or block them at any time.

### MCP servers with OAuth sign-in

Remote (HTTP/SSE) MCP servers can use OAuth instead of a fixed token: set **Authentication → OAuth** on the server under Settings → MCP servers. Every user then connects their own account under **Settings → Connected apps**, and the assistant uses the server's tools as that user. Tokens are stored per user, encrypted with the app secret, and refreshed automatically.

Chatty finds the authorization server through the MCP server's protected resource metadata and registers itself, in this order:

1. a client you registered by hand (client ID and optional secret on the server),
2. a **client ID metadata document**: Chatty's client ID is `<ORIGIN>/api/mcp-oauth/client-metadata.json` (needs a public `https` `ORIGIN`),
3. dynamic client registration, when the authorization server offers it.

The redirect URL to allow is `<ORIGIN>/api/mcp-oauth/callback`. Set `ORIGIN` so these URLs are stable. With Pocket ID, add the client ID URL to **Allowed metadata document URLs** and enable **Allow all metadata document clients** on the API, or register Chatty as an OIDC client with that redirect URL.

### Paperless-ngx

Each user can connect their own [Paperless-ngx](https://docs.paperless-ngx.com) under **Settings → Connected apps → Paperless**, with its address and an API token (in Paperless: **My Profile**). The assistant then gets four tools: `paperless_search`, `paperless_read`, `paperless_labels` and `paperless_file`, which shows a document's file below the reply. The file loads from Paperless each time; a copy is only saved in the chat's workspace when the assistant has to work on the file itself. Chatty only sends read requests, but the token can do whatever its Paperless user can, so create a separate Paperless user with only view permissions. Documents without an owner are visible to every Paperless user.

The token is stored encrypted with the app secret and only ever sent to that address; redirects are refused. LAN addresses work, `localhost` does not. With private data allowed (see [Private data](#private-data)), **Treat documents as private data** limits the tools to trusted models, and a chat that uses them becomes private.

### MCP gateway

`<ORIGIN>/api/mcp` serves Chatty's MCP servers to other MCP clients (Streamable HTTP, stateless). Clients authenticate with an API key that has the `mcp:use` scope, and the tools act as that key's user, with their memory, chats and OAuth sign-ins. Each key has its own tool access, picked per server or per tool when creating or editing it under **Settings → API**. A server with all its tools picked also gets tools it adds later. A key that was never edited gets the default servers: everything except `fs`, `code-exec`, `math` and `datetime` (coding agents have their own versions), `subagents` and `coding` (they only work inside a Chatty conversation), `agents` (agent runs use each agent's own tools, so they reach past the key's picks, and it can create and start coding agents that work in your repositories; turn it on only for clients you fully trust), `chat-search` and `memory` (they hand your past chats and notes to the client; keys created before this change keep them, and Settings → API points those keys out), and `paperless` (it hands over your documents). Private chats, notes and documents are never served through the gateway, whatever a key allows. Gateway calls never run with admin rights, even for an admin's keys. The **MCP gateway** guide (**Settings → API → Setup guides**) shows the keys with access, which keys reach each server, call counts and setup snippets.

When a client connects, Chatty tells it (in the MCP server instructions) to prefer the Chatty tools its key has over built-in ones that do the same job, such as web search, memory and skills, and lists your enabled skills by name and description. The client keeps its own file, shell and web fetch tools.

Clients can also **sign in with OAuth** instead of taking a key: Claude Code and Claude.ai only need the endpoint URL. They discover Chatty's OAuth server (`/.well-known/oauth-protected-resource`, dynamic client registration, PKCE) and open Chatty in the browser, where you approve them and pick their tools. Each approval becomes an API key marked with the client's name. Edit it to change its tools, or delete it to sign the client out. Set `ORIGIN` to Chatty's public URL so the URLs in the OAuth metadata match what clients use. Claude.ai connects from Anthropic's servers, so Chatty has to be reachable from the internet over HTTPS for it.

For Claude Code, including coding agents started through T3 Code (run this on the T3 host, then run `/mcp` in Claude Code and choose Authenticate):

```sh
claude mcp add --scope user --transport http chatty <ORIGIN>/api/mcp
```

Or with an API key instead of signing in:

```sh
claude mcp add --scope user --transport http chatty <ORIGIN>/api/mcp --header "Authorization: Bearer aic_..."
```

### T3 Code with Claude Code (optional)

The `t3code` service runs a [T3 Code](https://github.com/pingdotgg/t3code) server with Claude Code next to Chatty, for coding sessions in the browser. It's built from `docker/t3code` (the pinned T3 Code release, checked against its checksums). Claude Code isn't in the image: it's installed with Anthropic's installer on first start into the `t3code` volume and keeps itself up to date there. That volume is the container user's home (`/data`): T3 Code's database, Claude's install and login, git credentials and the projects in `~/projects`. Run one container per volume.

The image has Node.js 24 with npm, pnpm (through Corepack, so a project gets the version its `packageManager` field names) and Python 3 with pip and venv. `npm install -g` installs into `~/.local` in the volume. Debian doesn't let pip install into the system Python, so use a virtual environment (`python -m venv .venv`).

1. Make a sign-in token for your Claude subscription on a machine with a browser: `claude setup-token`. It's valid for a year and isn't saved anywhere, so copy it into `.env` as `CLAUDE_CODE_OAUTH_TOKEN=sk-ant-oat01-...`. Don't also set `ANTHROPIC_API_KEY` for this service, since it takes priority over the token. To sign in interactively instead, leave the token out and run `docker compose exec -it t3code claude` then `/login`; that login is kept in the volume.
2. Add the `t3code` service from the [quick start](#quick-start-docker-compose) and run `docker compose up -d`. With this repository's `docker-compose.yml`, run `docker compose --profile t3code up -d` instead. The image is published as `ghcr.io/kellojo/chatty-t3code`. It runs as uid 1000, so with a bind mount, give that user the folder first: `mkdir t3code && sudo chown 1000:1000 t3code`.
3. Get a sign-in link: `docker compose exec t3code t3 auth pairing create --base-url http://localhost:3773`. It works once and expires after 5 minutes. A browser that opened it stays signed in, until it goes 30 days unused. A fresh token is also printed to the log at every start. Revoke sessions with `t3 auth session revoke <id>` or in T3 Code under **Settings → Sharing & access**.

The port is published on `127.0.0.1` only, since the server speaks plain HTTP. To reach it from elsewhere, put an HTTPS reverse proxy in front on its own (sub)domain, then use that address as `--base-url`. Claude runs in full-access mode inside the container, with the container as the boundary, and it can reach the internet (Anthropic's API, git remotes, package registries).

**Git, pull requests and Chatty's MCP servers.** All optional, set as environment variables on the `t3code` service. Agents can read every one of them, so keep each token as narrow as the host allows.

| Variable                          | What it does                                                                                                                                                                                                                                                                                                                                                |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GH_TOKEN`                        | GitHub: clone and push over HTTPS, and T3 Code's pull requests, issues and checks. Use a fine-grained token limited to the repositories it needs, with Contents and Pull requests read/write.                                                                                                                                                               |
| `GITEA_TOKEN`, `GITEA_CLI_HOST`   | A Gitea or Forgejo server, e.g. `GITEA_CLI_HOST=https://git.example.com`: clone and push over HTTPS, and pull requests, issues and checks through the bundled [`gt`](https://gitea.com/gitea/cli). Make the token under **Settings → Applications** with repository read/write and user read; to limit it to some repositories, give it to a separate user. |
| `GIT_USER_NAME`, `GIT_USER_EMAIL` | The author of the agents' commits.                                                                                                                                                                                                                                                                                                                          |
| `CHATTY_API_KEY`                  | A Chatty API key with the MCP gateway scope: every agent session gets Chatty's MCP servers, as far as the key allows. `CHATTY_MCP_URL` sets the address (default `http://chatty:3000/api/mcp`, Chatty's container on the same network).                                                                                                                     |

The tokens stay in the environment: git asks a credential helper that answers from `GH_TOKEN` and `GITEA_TOKEN` per host, and `gt` reads `GITEA_TOKEN` itself. Chatty's server is added once to T3 Code's settings as `${CHATTY_API_KEY}`, which T3 Code fills in when a session starts; change it in **Settings → Tools** like any other server. Remotes must use `https://` addresses for the tokens to apply.

## Private data

An admin turns on **Settings → Private data → Allow private data** to let users mark chats, memory notes, documents and agents as private (off by default; turning it off only hides the controls, so what is already private stays private). **The rule:** private data only reaches providers an admin marked **Can process private data** (Settings → Providers), so a chat holding private data only ever runs on those models. Tools are not restricted.

- **Trusted providers.** Tick _Can process private data_ in a provider's create or edit dialog. Any provider type qualifies; the dialog hints when a URL looks local and warns when private data would go to a public host. Nothing is trusted after an upgrade, so nothing changes until you opt in.
- **What is private.** A chat you lock (composer or chat menu), a chat started from a private agent, notes marked _Private_ in the memory editor (admins only for shared notes), and files under `documents/<user>/private/`. **A chat becomes private permanently** once it reads private data (a private note, a private chat, a private agent's result); it says so in the chat. Making it public again needs a confirmation, and text an untrusted provider already received can't be recalled.
- **Making chats private.** _New chats are private_ (Settings → Private data) starts every new chat locked; the lock can still be turned off per chat. To make an existing chat private, use _Make private…_ in its menu, or _Select…_ in the chat list to make several private at once (coding chats can't be). The dialog can replace the title with a placeholder and lists the memory notes written after a memory run read the chat, to mark them private too (best effort). What models already received and push notifications already sent can't be recalled. Settings → Providers asks once whether existing LM Studio and Ollama providers may process private data.
- **What a private chat can do.** It only runs on trusted models: the model picker greys out the rest, mapping fallbacks to untrusted providers are skipped, and title, compaction and summaries use a trusted model (the role model if trusted, else the chat's own) or a placeholder title. Image and speech tools only use trusted providers, agents it starts run privately (so on trusted models only), and a hand-off draft is written by a trusted model. All other tools work as usual, so anything a tool sends out (a web fetch URL, an MCP server, a coding task or hand-off) is up to you and the model. Notes it writes are private, and files it writes into documents go to `documents/<user>/private/`. Dictation and read-aloud only use trusted speech models or on-device browser voices; push notifications say "Private chat" without the title.
- **Automatic marking.** When the _Decisions_ role (Settings → Defaults) is a model on a trusted provider, every memory note a chat or memory run saves is checked for personal information (names, contact details, birth dates, specific people such as family members) and for health, money, secrets and personal matters, and marked private if it has any (it says why in the memory editor, where you can turn it off). It only ever adds the flag; without a trusted Decisions model, nothing is checked.
- **Presidio (optional).** A self-hosted [Presidio](https://github.com/data-privacy-stack/presidio) analyzer finds e-mail addresses, phone numbers, IBANs, card and ID numbers with patterns and checksums, which the Decisions model gets wrong both ways. Run the published `ghcr.io/kellojo/chatty-presidio:latest` image next to Chatty (the `presidio` service in the [quick start](#quick-start-docker-compose)), then connect `http://presidio:3000` in **Settings → Services → Private data** or set `PRESIDIO_URL`. Every check then asks it next to the Decisions model, and its hits (minus example data such as `example.com` addresses, 555-01xx numbers and test cards) mark the chat or note private even when the model fails. It only adds to the Decisions model's check, which still has to be set up, and it doesn't detect health or money topics. The text being checked is sent to it, so use your own instance; like SearXNG it may be on localhost or a private network. That image is built from `docker/presidio` and analyzes English and German text: on top of Presidio's stock image (English only) it adds a German spaCy model and the German recognizers (Steuer-ID and Steuernummer, Personalausweis, Reisepass, Sozialversicherungs- and Krankenversichertennummer, Führerschein; numbers with a check digit only count when it's valid). Chatty asks each instance which of the two languages it supports, so the stock image works too, for English only. The image is about 1.6 GB.
- **Chats that can reach an untrusted model** never see private items: memory and chat search hide them ("N private results hidden"). A mapping with one untrusted target counts as untrusted. The _strict memory privacy_ setting hides memory and past chats from untrusted models altogether.
- **Learned preferences.** Chats with memory on get the user's preferences note (`user/preferences.md`, written by the memory agents) in their system prompt, up to about 400 tokens, so small models follow it without searching memory. When the user states a lasting preference ("always use metric"), the chat saves it there right away with the `remember_preference` tool, so it applies from the next message instead of after the next memory extraction. It is sent to every chat model, external ones included, unless the note is private or _strict memory privacy_ is on and the model is untrusted. Settings → Conversation shows exactly what is sent and turns it off.
- **Private MCP servers.** Turn on _Returns private data_ in an MCP server's add or edit dialog (Settings → MCP servers) for a server whose tools hand out private data. Its tools are only offered to chats and agent runs whose every model is on a trusted provider, calling one makes the chat private, and API keys (the MCP gateway) never get it.
- **API callers** (`/v1/*`, decisions, the MCP gateway) own their payload, so they are not private unless they use a mapping marked _Trusted providers only_ (Settings → Mappings).

**Not covered:** what a trusted provider does with the data (trusting a cloud provider, or a LAN proxy that forwards to one, means trusting where it sends data); anyone with shell or database access (private data is stored in plain text); data pasted into a non-private chat; the user's own browser extensions. What tools send out (web fetch, web search, `fs_curl`, MCP servers, coding tasks); `ALLOW_PRIVATE_NETWORK_FETCH` still only decides which addresses the fetch tools may reach. Admins can see in Usage → Requests which models a private chat used and when, but not its content. Providers are shared across the instance, so the admin's trust choice applies to everyone's private data, and private shared notes are readable by every user's trusted chats.

## Data, backups and restore

All state lives in the mounted volumes:

| Volume        | Contents                                                                                       | Back up? |
| ------------- | ---------------------------------------------------------------------------------------------- | -------- |
| `/data`       | SQLite database (users, chats, agents, settings, encrypted secrets) and `.secret` (see below)  | **Yes**  |
| `/memory`     | Memory bundles (markdown files); the search index in the database is rebuilt from them on boot | **Yes**  |
| `/skills`     | User and shared skills                                                                         | **Yes**  |
| `/documents`  | Uploaded documents                                                                             | **Yes**  |
| `/workspaces` | Chat attachments and canvas images, plus agent sandboxes (removed after `WORKSPACE_GC_DAYS`)   | **Yes**  |

Provider keys, MCP tokens and OAuth tokens are encrypted with `APP_SECRET`. If `APP_SECRET` is not set, Chatty generates one and stores it in `/data/.secret`. **Keep the secret with your backups**: a database restored with a different secret loses every stored provider key and token, and they have to be re-entered. Whoever has both can read all of them, so encrypt the backup or keep the secret in a separate place, such as a password manager.

### Backing up

The simplest consistent backup is to stop the container, copy the volumes, and start it again:

```sh
docker compose stop app
tar czf chatty-backup-$(date +%F).tar.gz data memory skills documents workspaces
docker compose start app
```

To back up without downtime, take an online snapshot of the database (copying the `.db` file of a running instance can produce a corrupt copy, because SQLite runs in WAL mode), then copy the other volumes:

```sh
docker exec chatty node -e "require('better-sqlite3')('/data/ai-chat.db').backup('/data/backup.db').then(() => console.log('ok'))"
```

Then archive `data/backup.db`, `data/.secret` (if used), `memory`, `skills`, `documents` and `workspaces`.

### Restoring

1. Stop the container.
2. Replace the volume contents with the backup. When restoring an online snapshot, rename `backup.db` to `ai-chat.db` and delete any leftover `ai-chat.db-wal` / `ai-chat.db-shm` files.
3. Make sure `APP_SECRET` (or `/data/.secret`) matches the one in use when the backup was taken.
4. Start the **same or a newer** Chatty version as the one that took the backup. A newer version migrates the database on boot.

## Upgrading

1. **Back up first** (see above). Database migrations cannot be undone.
2. Pull the new image and recreate the container: `docker compose pull && docker compose up -d`. Stop the old container before starting the new one; never run two versions against the same volumes.
3. On boot, Chatty applies any new numbered migrations from `migrations/` in order, each inside a transaction, and records them in the `_migrations` table. A migration that fails is rolled back, and Chatty cannot open its database until the problem is fixed; the logged error names the failing migration file. To recover, restore the backup or go back to the previous image.

**Bundled MCP servers regrouped (migration `0081`).** The `settings` server is removed, `wait` is now a tool of `datetime`, `math` and `datetime` are always loaded, and `run_subagent` and the coding tools moved out of `agents` into the new `subagents` and `coding` servers. API keys that granted `settings` or `wait` lose those grants; grant `datetime` instead if a key needs `wait`. `SETTINGS_MCP_WRITE` no longer has any effect and can be removed from your environment.

**Older `preferences/` memory notes.** Chats only get `user/preferences.md`. Bundles that still keep preferences as separate notes under `preferences/` are tidied by the memory cleanup agent, which the daily job asks to run (at most once a day, until three cleanups have run), so the move can take a few days. Private notes there are left alone, and nothing is asked for users with strict memory privacy on.

**Downgrading.** Migrations are forward-only; there are no down migrations. An older version starts against a newer database but may fail on the changed schema. To roll back, restore the backup taken before the upgrade and run the previous image.

**Stability.** From 1.0 on, upgrades within the same major version keep the database, the volume layout and the environment variables backward compatible: existing installs keep working after pulling a new image. Breaking changes to any of those only ship in a new major version, with notes in the release.

> **Storage paths now set by the image.** The image sets `DATABASE_PATH=/data/ai-chat.db` and `MEMORY_VOLUME`, `SKILLS_VOLUME`, `DOCUMENTS_VOLUME` and `WORKSPACES_VOLUME` to `/memory`, `/skills`, `/documents` and `/workspaces`. Variables you set yourself still win, so installs that set them see no change. If you left one unset, the app used the matching path under `/app` (e.g. `/app/data`, `/app/skills`) and will now look in the root path instead. Before upgrading, either set the variable to the old path, or move your mount or data to the new one. Data that only lived inside the container can be copied out with e.g. `docker cp chatty:/app/skills/. ./skills/` (skip the `defaults` folder). Earlier versions of this README did not set `SKILLS_VOLUME`, so check skills in particular. If the database ends up in a different place than its data, Chatty starts on an empty database, and with signup enabled the first person to register becomes admin.

## Development

```sh
pnpm install
pnpm dev
```

## Commands

| Command                   | Description                                    |
| ------------------------- | ---------------------------------------------- |
| `pnpm check`              | Typecheck (`svelte-kit sync` + `svelte-check`) |
| `pnpm lint`               | Prettier + ESLint                              |
| `pnpm test:unit`          | Unit tests (vitest, watch)                     |
| `pnpm test:unit -- --run` | Unit tests once                                |
| `pnpm test:e2e`           | E2E tests (build + preview + Playwright)       |
| `pnpm test`               | Full suite (unit + e2e)                        |
