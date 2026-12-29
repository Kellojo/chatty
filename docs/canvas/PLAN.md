# Canvas — plan

A whiteboard you work on _with_ the AI. You talk to it through the same floating chat bar as a
normal chat; it answers by placing and editing things on the board: live HTML previews, images,
sticky notes, frames, maps, links. You can add your own items and leave comments that the AI
reads and resolves. Works in normal chat and in coding mode.

Mocks: [`mocks/canvas.html`](mocks/canvas.html) — open with `?state=design|trip|focus|empty|mobile`.

## 1. What it's for (the jobs to be done)

| Job                      | What the board holds                                            | What the AI does                                                                                                                                |
| ------------------------ | --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| **Design an interface**  | 2–4 HTML variants in a frame, reference screenshots, notes      | Writes variants as self-contained HTML, revises a variant into a new _version_, answers comments pinned on a variant, makes a "variant of this" |
| **Plan a trip**          | Map, one frame per day with place cards, checklist note, budget | Searches places/web, lays out days, keeps map pins in sync with place cards, flags gotchas as notes                                             |
| **Brainstorm / plan**    | Sticky notes, frames as clusters, arrows                        | Generates notes, clusters them into frames, summarises a frame into a text item                                                                 |
| **Coding** (coding mode) | `html_render` outputs, workspace screenshots, notes             | The T3 agent's HTML renders and images land on the board automatically; the agent can also call board tools through Chatty's MCP gateway        |

Non-goals for v1: realtime multi-user collaboration, freehand-drawing fidelity (pen is basic),
Excalidraw/Figma import, presentation mode.

## 2. Key decisions

1. **A canvas is a view of a conversation, not a separate object.** `boards.conversation_id` is
   1:1 with a conversation. A conversation that has a canvas gets a **Chat | Canvas** toggle in
   the topbar; any other chat opens one from its title menu ("Open canvas", also in the command
   palette), so chats that never use a canvas don't carry the toggle. "New canvas" in the
   sidebar creates a conversation and opens it in canvas view. Everything a chat has (model
   picker, memory, attachments, branches, coding mode) just works, and the transcript is
   still there in Chat view or the canvas's chat drawer.
   _Why:_ coding mode already reuses `ChatView` + `/api/chat`; a separate board entity would need
   its own model loop and would fork coding support.
   **ChatView hosts the canvas.** Canvas view is ChatView with a different layout, not a second
   chat client, so every composer feature keeps working unchanged: queue, attachments, skills,
   coding approvals and answers, private-data checks, stream resume and background chats. The
   board is the background layer, the composer floats over it, and the message timeline moves
   into a drawer (§5).

2. **Own DOM renderer in Svelte, not Excalidraw.** Items are real DOM nodes inside one
   `transform: translate() scale()` world layer.
   _Why:_ the core items (sandboxed HTML iframes, images, markdown, maps) are DOM anyway.
   Excalidraw can't host arbitrary HTML (allow-listed embeds only), and the whiteboard repo shows
   the React-island cost (prop ping-pong, theme workarounds, MutationObserver toolbar hacks).
   The v1 lesson from that repo — a 1.4k-line `BoardController` — is avoided by splitting into
   small modules (§5).

3. **Items are rows, not a JSON blob.** `board_items` has one row per item with a `version`
   counter. AI tool calls and user edits go through the same `applyOps()` server function, so
   validation, versioning and events live in one place. Last-write-wins per item (single user,
   multiple tabs) — no CRDT.

4. **The AI writes a small spec; the server expands it** (borrowed from the whiteboard repo's
   `elements.ts`). Tools take `{type, x?, y?, w?, h?, parent?, …}`; omitted geometry is resolved
   by a **placement helper** (next free slot right of / below the anchor, or inside `parent`
   frame on a grid). The whiteboard repo had no layout engine and relied on prompt rules; the
   models often overlapped items.

5. **HTML items are versioned.** Each AI edit of an HTML item appends a row in
   `board_item_versions`; the item points at its current version. This is what makes "design an
   interface" work: compare v2 ↔ v3, roll back, branch a variant.

6. **HTML is served sandboxed, never inlined.** `GET /api/boards/[id]/items/[itemId]/html?v=`
   checks that the board's conversation belongs to the session user (404 otherwise) and returns
   `sandboxedHtmlResponse()` from `src/lib/server/t3/html-render.ts` (CSP `sandbox allow-scripts
allow-forms allow-downloads; frame-ancestors 'self'; base-uri 'none'; form-action 'none'`,
   nosniff, no-referrer, no-store). The `<iframe>` repeats it: `sandbox="allow-scripts
allow-forms allow-downloads"`, `referrerpolicy="no-referrer"`, `loading="lazy"`.
   `allow-same-origin`, `allow-top-navigation` and `allow-popups` are **never** granted, so a
   page can't read Chatty cookies or navigate the app; links go through the existing
   `ui/open-link` postMessage (`src/lib/html-render.ts`) and the link-safety modal. Iframes are
   inert (`pointer-events: none`) until you enter **Interact** mode (double-click, or Enter on a
   focused item); Esc exits.

7. **Comments are first-class and AI-addressable.** A comment pins to an item (with an offset)
   or to a board point. "Ask AI" on a thread sends the thread + the pinned item as context; the
   AI replies in the thread and can resolve it.

8. **Chatty's canvas and the separate whiteboard app (`../whiteboard`, Excalidraw) both stay,
   with different jobs.** Whiteboard is the drawing and live multi-user tool. Chatty's canvas is
   the AI workspace: HTML previews, comments, chat bar, coding mode. This avoids building one
   editor that tries to do both. See §2.1 for what is reused and how the two sets of tools coexist.

### 2.1 Relation to the whiteboard app

Today the whiteboard app is connected to Chatty as an external MCP server (`create_board`,
`add_elements`, `get_board`, … through `mcp/clientManager.ts`), so Chatty can already draw on
whiteboard boards from a normal chat. That stays.

|                                                          | whiteboard (Excalidraw)           | Chatty canvas                               |
| -------------------------------------------------------- | --------------------------------- | ------------------------------------------- |
| Purpose                                                  | Drawing tool the AI can also edit | AI chat whose output is laid out on a board |
| Live HTML, comments, sticky notes, chat bar, coding mode | —                                 | ✓                                           |
| Multi-user realtime, rich drawing, shapes, folders       | ✓                                 | — (single user; tabs stay in sync)          |

**Ported, not shared.** The two repos have no common package, and their element models differ
(Excalidraw elements vs. canvas items), so code is copied and adapted, never imported across
repos. The ported pieces:

| From whiteboard                                                           | To Chatty                                                  | Notes                                                                                                                                                         |
| ------------------------------------------------------------------------- | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Simple-spec → full element expansion (`src/lib/server/mcp/elements.ts`)   | `src/lib/server/boards/placement.ts` + `items.ts` defaults | Keeps the idea, adds placement. Whiteboard relied on prompt rules, and models overlapped items.                                                               |
| `describeElements` compact read-back                                      | `src/lib/server/boards/describe.ts`                        | Same output style: ids, rounded rects, labels, non-default colours only.                                                                                      |
| Text-size estimate (`CHAR_WIDTH = 0.5 × fontSize`, greedy wrap)           | `src/lib/boards/geometry.ts` `estimateTextSize`            | Used to size AI-placed notes before the client measures them.                                                                                                 |
| Image fetch with SSRF block + MIME sniff (`src/lib/server/mcp/images.ts`) | Phase 3 `add_items({type:'image', url})`                   | Chatty already has an `api/image` proxy with its own trust rules. That proxy is the first choice; the port is only needed if the model passes arbitrary URLs. |
| Live map (`src/lib/board/live-map.ts`)                                    | Phase 3 `map` item                                         | Chatty already ships leaflet; the port is the item wrapper, not the map.                                                                                      |

**Tool collision.** Tool names are global and unprefixed: `buildTools` keeps raw MCP names and
skips a later server's tool if the name is already taken, logging only a warning. Whiteboard
already owns `get_board`, `list_boards`, `create_board`, `add_elements`, `update_elements` and
`delete_elements`. So **every canvas tool is prefixed `canvas_`** (`canvas_get_board`,
`canvas_add_items`, …), and no name can clash with whiteboard or anything else. A Phase 1b unit
test builds the catalog with the builtin board server plus a fake external server that exposes
whiteboard's tool names, and asserts both sets are present. With names disjoint, the rules are
about choosing the right tool:

- The board section of the system prompt (§6.3) says: "This conversation has a canvas. Use the
  `canvas_*` tools for it. Use whiteboard tools only when the user names their whiteboard app or a
  whiteboard board."
- Canvas tools are **always loaded, never deferred** (`load_mode='always'`), so they're in the
  model's tool list from the first step. Their descriptions start with "This conversation's
  canvas:".
- Nothing is hidden or disabled. A user who asks "put this on my whiteboard" still gets the
  whiteboard.

**Later (not scheduled):** "Export frame to whiteboard". It converts notes, text, frames, images
and arrows into whiteboard specs and sends them through the connected whiteboard MCP tools, for a
board that outgrows Chatty and needs drawing or collaboration. HTML items export as link cards.
No whiteboard changes are needed.

## 3. UX

### 3.1 Layout (desktop) — mock `design`

- **Canvas** fills the content area right of the app sidebar; dotted grid background.
- **Top bar:** the existing `ChatTopbar` stays, with the same title, model picker and actions,
  plus the **Chat | Canvas** segmented toggle. On the canvas it is transparent over the board.
  The mock's floating title island stands for this bar.
- **Top-right island:** undo, zoom % (click → zoom menu: fit, 50/100/200%), zoom to fit,
  share/export, chat drawer toggle.
- **Left toolbar (vertical):** Select V, Hand H · Note N, Text T, Frame F, Arrow A, Pen P ·
  Image, HTML, Comment C. Shortcut hints in the corner of each button.
- **Bottom-right:** minimap (click/drag to jump). Hidden below 900px width, and hidden while the
  dock would sit within 16px of it.
- **Bottom-centre: floating chat dock** (same `PromptInput` as chat, max-w-3xl, on the top bar's column):
  - **Selection chips**: selected items become context chips automatically (removable). With
    nothing selected, the visible viewport is the context. There is one composer state per
    board: the drawer's composer (§3.2) shows the same chips and "Ask AI" thread context, and
    the draft text moves between dock and drawer.
  - **Reply card** above the bar: the latest assistant text, collapsed to ~3 lines, with
    _Show changes_ (zooms to and flashes the changed items), _Undo AI changes_ (reverts the whole
    turn's ops), _Open chat_. It folds into a one-line "Chatty updated 2 items" pill when you
    start panning or editing, or after 8 s without hover. It never covers board content you are
    working on.
  - **Status pill** while streaming: "Placing 3 variants…" + Stop.
- **AI-placed items** show a ghost/shimmer placeholder at their final position while the tool
  call streams, so the board doesn't jump. Items created/edited by the AI carry a small "AI"
  badge until you touch them.

### 3.2 Chat drawer — mock `trip`

Toggle from the top-right. A 380px right panel with the full transcript (reuses
`MessageTimeline`) and the composer docked inside it; the floating dock hides while the drawer is
open. Board tool calls render as compact rows ("Added 11 items to the board · Show").

### 3.3 HTML item focus & versions — mock `focus`

Selecting an HTML item shows a context toolbar: **Interact**, **version picker** (v3 ▾ with
summaries, _Compare side by side_, _Restore this version_, which appends a new version that
copies the old content, so history is never rewritten), **Source** (read-only code view, reuse the coding file
viewer's highlighter), **Open** (full-tab sandboxed page), **Duplicate as variant**, ⋯ (resize
presets: mobile 390, tablet 768, desktop 1280; delete). Compare creates a temporary split view of
two versions, not new board items.

### 3.4 Empty canvas — mock `empty`

"What are we working on?" with four templates: **UI design**, **Trip plan**, **Brainstorm**,
**Blank**. A template sets the board's _preset_ (adds a short system-prompt section, see §6.3) and
seeds a frame or two. The chat bar placeholder shows example prompts.

### 3.5 Mobile — mock `mobile`

Top bar collapses to back · title (opens the menu) · icon-only Chat/Canvas toggle. The board is
**view only**: no tool strip, undo/redo, selection or editing. One-finger drag pans from anywhere,
also on items; pinch or the zoom menu zooms. Changes go through the chat. The reply card shrinks
to one line ("Tap to open chat") and opens the drawer as a bottom sheet. Comment threads also open
as a bottom sheet (tapping a pin), never as a floating popover.

### 3.6 Interaction details

- Pan: space+drag, middle mouse, two-finger trackpad scroll; zoom: ctrl/⌘+wheel, pinch, clamp
  10%–400%, zoom around cursor.
- Select: click, shift-click, marquee; move with snapping to other items' edges/centres (threshold
  scales with zoom); 8 resize handles; Alt-drag duplicates; ⌘C/⌘V, ⌘D, Delete, ⌘Z/⇧⌘Z,
  [ ] for z-order, ⌘A.
- Right-click (or an item's ⋯ button) opens a menu: edit, cut/copy/paste, duplicate, align, wrap in
  a frame, z-order, zoom to selection (⇧2), and export. View only boards keep export and zoom.
- **Export as image**: the whole board, a frame, or the selection as a PNG (`POST
/api/boards/[id]/image`), rendered by the same headless browser as `canvas_screenshot`, so it needs
  `BROWSER_WS_URL`. A single page is exported without its title bar; a single image is its own file.
- Text editing: double-click note/text → `contenteditable` with plain text + light markdown.
- Drop or paste an image/file → uploaded as an attachment, placed at the cursor.
- Paste a URL → link card (title/favicon via existing `webfetch`); YouTube/Maps URLs → embed.
- Frames: moving a frame moves its children; dropping an item into a frame reparents it.
- Arrows bind to items (`from`/`to` ids) and re-route when items move (straight or one-bend).
  Phase 1a ships plain arrows with free endpoints; binding comes in Phase 2b.
- Viewport (x, y, zoom) is saved per board per device in `localStorage`.

### 3.7 Loading, error and empty states — mocks `trip` (ghost), `focus` (failed card)

| Situation                                                | What you see                                                                                                                                                                                                                                                                                                                                                                                                   |
| -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Board loading                                            | Islands render immediately; items fade in; skeleton rects from the cached last layout.                                                                                                                                                                                                                                                                                                                         |
| AI tool call streaming                                   | Dashed **ghost** at the final rect with "Adding “Pastéis de Belém”…" (from partial tool input).                                                                                                                                                                                                                                                                                                                |
| AI tool call rejected (zod / unknown id / board too big) | Ghost turns into a red-outlined card for 4s, then disappears; the error goes back to the model as the tool result (`err()` in `servers/shared.ts`) so it can retry, and the chat drawer shows the failed call like any tool error. Nothing half-applied: `applyOps` runs in one SQLite transaction.                                                                                                            |
| HTML fails to render                                     | Iframe posts `error` events via the existing postMessage bridge; card shows **Preview failed to load** + first error line, _Ask AI to fix_ (sends error + source to chat), _View source_. Older versions stay usable. A page that never reports ready within 10s shows the same card with "Timed out".                                                                                                         |
| Image missing                                            | Grey placeholder with filename + "Image unavailable", keeps its size.                                                                                                                                                                                                                                                                                                                                          |
| Image from a blocked host                                | Placeholder "Blocked: host" with **Load** (this once) and **Trust host**, same rules as images in replies. The canvas tools warn the model about it, and `canvas_screenshot` leaves the image out too.                                                                                                                                                                                                         |
| SSE disconnected                                         | Top-right island shows "Offline · 2 edits queued". Queued ops retry on reconnect. If the server has a newer version of an item, or the item was deleted or moved to another frame in the meantime, that op is **skipped**, never merged blindly. The toast lists the skipped items ("1 edit skipped: ‘Keep it to one screen’ was deleted"), using the same wording as the skipped items after Undo AI changes. |
| Item `error` state                                       | `props.error?: string` is a transient client field, never stored.                                                                                                                                                                                                                                                                                                                                              |

### 3.8 Accessibility & keyboard

- **Tab order:** top-left island → left toolbar → board items (reading order: frames top-to-bottom,
  left-to-right, children inside their frame) → top-right island → chat dock. `F6` cycles between
  these regions.
- **Items are focusable** (`tabindex="0"`, `role="group"`, `aria-label="Note: Keep it to one
screen"`, `aria-roledescription="board item"`). Arrow keys nudge 1px (Shift: 10px), Enter edits
  text or enters Interact for HTML/maps, Esc steps back out, Delete removes, `/` focuses the chat
  bar. All toolbar buttons have labels + tooltips with the shortcut.
- **Visible focus**: 2px `--ring` outline, distinct from the blue selection outline.
- **Screen readers:** an `aria-live="polite"` region announces AI changes ("Chatty added 3 items
  to Sign-up variants") and errors; a hidden "Board outline" list (also used by Search ⌘F) lists
  items by frame so the board is navigable without pointing.
- **Reduced motion:** `prefers-reduced-motion` disables ghost shimmer, zoom-to animations and
  item fade-ins (jump instead). Sticky colours keep ≥4.5:1 text contrast in both themes.
- Touch targets ≥ 40px on coarse pointers (`pointer-coarse:` variant, like the topbar does).

## 4. Data model (migration `0101_boards.sql`)

```sql
CREATE TABLE boards (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL UNIQUE REFERENCES conversations(id) ON DELETE CASCADE,
  version INTEGER NOT NULL DEFAULT 0,             -- bumped once per applyOps; board.updated carries it
  preset TEXT NOT NULL DEFAULT 'blank',          -- blank | design | trip | brainstorm
  thumbnail_attachment_id TEXT,                   -- optional, rendered client-side
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);

CREATE TABLE board_items (
  id TEXT PRIMARY KEY,                            -- short ids ("n7", "html3") are fine per board
  board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('note','text','image','html','markdown','link','frame',
                                     'arrow','map','place','drawing')),
  parent_id TEXT,                                 -- frame membership
  x REAL NOT NULL, y REAL NOT NULL, w REAL NOT NULL, h REAL NOT NULL,
  rotation REAL NOT NULL DEFAULT 0,
  z REAL NOT NULL,                                -- stacking order: new = max + 1; "to back" = min - 1
  props TEXT NOT NULL DEFAULT '{}',               -- type-specific JSON (zod-validated per type)
  current_version_id TEXT,                        -- html items
  created_by TEXT NOT NULL CHECK (created_by IN ('user','ai')),
  ai_turn_id TEXT,                                -- display only: drives the "AI" badge; undo uses board_ops
  version INTEGER NOT NULL DEFAULT 1,
  deleted_at INTEGER,                             -- soft delete, enables "undo AI changes"
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
CREATE INDEX idx_board_items_board ON board_items(board_id) WHERE deleted_at IS NULL;

CREATE TABLE board_item_versions (                -- html (and later markdown) history
  id TEXT PRIMARY KEY,
  item_id TEXT NOT NULL REFERENCES board_items(id) ON DELETE CASCADE,
  n INTEGER NOT NULL, summary TEXT, content TEXT NOT NULL,
  snapshot_attachment_id TEXT,                    -- PNG posted back by the page (§5)
  created_by TEXT NOT NULL, message_id TEXT, created_at INTEGER NOT NULL
);

CREATE TABLE board_ops (                          -- append-only log, powers undo of an AI turn
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  turn_id TEXT,                                   -- user message id the AI turn answers; null for user ops
  kind TEXT NOT NULL DEFAULT 'item',              -- 'item' | 'comment'
  item_id TEXT,                                   -- set when kind = 'item'
  comment_id TEXT,                                -- set when kind = 'comment'
  before TEXT, after TEXT,                        -- kind 'item': item row JSON (geometry + props); html
                                                  -- content is never copied, only current_version_id.
                                                  -- kind 'comment': the board_comments row JSON
                                                  -- (null before = created, null after = deleted)
  created_at INTEGER NOT NULL
);

CREATE INDEX idx_board_ops_turn ON board_ops(board_id, turn_id) WHERE turn_id IS NOT NULL;
CREATE UNIQUE INDEX idx_board_item_versions_n ON board_item_versions(item_id, n);

CREATE TABLE board_comments (
  id TEXT PRIMARY KEY,
  board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  thread_id TEXT NOT NULL,                        -- = id of the first comment
  item_id TEXT REFERENCES board_items(id) ON DELETE SET NULL,  -- items are soft-deleted, so this only
                                                  -- fires on the 30-day hard purge, by which point the
                                                  -- thread already shows "on a deleted item"
  x REAL, y REAL,                                 -- offset within item, or board coords
  author TEXT NOT NULL,                           -- 'user' | 'ai'
  body TEXT NOT NULL, resolved_at INTEGER, created_at INTEGER NOT NULL
);
```

Plus the server itself: `src/lib/server/mcp/servers/board.ts` exporting `createBoardServer`,
registered as `board: createBoardServer` in `BUILTIN_SERVERS`
(`src/lib/server/mcp/servers/index.ts`), and the builtin MCP seed row, with the same column list as `0083_builtin_websearch.sql`:

```sql
-- Server names are unique: a user-added server already called "board" is renamed, as 0083 did.
UPDATE mcp_servers SET name = 'board-custom' WHERE name = 'board' AND builtin = 0;
INSERT OR IGNORE INTO mcp_servers (id, name, transport, builtin, load_mode, enabled)
VALUES ('builtin-board', 'board', 'builtin', 1, 'always', 1);
```

`load_mode = 'always'` is safe because `buildTools()` filters the row out unless the
conversation has a board. The new clause goes in the existing row filter in
`src/lib/server/tools/registry.ts`, next to the `memory` and `websearch` special cases:
`(row.builtin !== 1 || row.name !== 'board' || (!!ctx.conversationId && hasBoard(db, ctx.conversationId)))`,
where `db` is the `getDb()` handle the registry already uses, and `hasBoard` is a one-row `SELECT 1`
in `src/lib/server/boards/repo.ts`.

**Allowlists.** A conversation or agent with a tool allowlist (`agentAllowlist`), or limits that
exclude tools (`excludeTools`), would otherwise drop every `canvas_*` tool. The board is part of
the conversation, not an optional capability. So `buildTools` gets a new input,
`allowlistExemptServers?: string[]`, which `prepareTurn` sets to `['board']` when the conversation
has a board. In the allowlist branch of the filter (`if (input.agentAllowlist)` in
`registry.ts`), tools whose server is in that list are kept even when the allowlist doesn't name
them. `excludeTools` still applies afterwards: an agent run that explicitly excludes
`canvas_set_html` doesn't get it. `privateOnly` and the private-server rule don't affect the
board server (it is not `private`). A Phase 1b test covers this: an allowlisted conversation with a
board still gets `canvas_get_board`.
A board comes to exist in exactly two ways: "New canvas" in the sidebar, or switching an
existing chat to Canvas view (`POST /api/boards {conversationId}`, idempotent). **Gateway exposure:** add `'board'` to `HIDDEN_BY_DEFAULT` in
`src/lib/server/db/repo/mcp-gateway.ts`. API keys only get it when the user ticks it in the
key editor, which is the step that enables §6.4 path 2. Existing keys with an explicit list are
unaffected. Keys with `NULL` access resolve through `defaultMcpAccess`, so the hidden-by-default
rule covers them too.

**Lifecycle & growth.**

- Deleting a conversation soft-deletes it as today; when the existing purge in
  `src/lib/server/jobs.ts` hard-deletes it, `ON DELETE CASCADE` removes the board, items,
  versions, ops and comments. Board-image attachments go with the conversation's attachments.
- Daily job (`startDailyJobs`): hard-delete items soft-deleted > 30 days ago; trim `board_ops`
  to the last 50 AI turns per board (older turns can no longer be undone — the button hides);
  keep at most 25 `board_item_versions` per item. The oldest go first, but the trim never drops
  the current version or a version referenced by a retained `board_ops` row. A 25-version cap
  plus 50 turns of ops therefore stays bounded (ops are a few hundred bytes each, and the
  512 KB HTML lives once per version).
- Limits enforced in `applyOps`: 2,000 live items per board, 512 KB per HTML version, 200 items
  per tool call. Errors name the limit.
- Backups: everything is in the SQLite DB + `documents/`, so the README's backup section already
  covers boards; add one line saying so.

**Reference integrity.** `parent_id`, arrow `from`/`to` and map `markers[].itemId` point at other
items, and the JSON ones can't have foreign keys, so `applyOps` owns them:

- An op that references a missing or soft-deleted item is rejected with a named error ("arrow
  a3: `to` item n9 does not exist").
- Deleting an item updates its dependants **in the same transaction, as extra logged ops**. An
  arrow bound to it becomes free-ended at its last position, and a map marker drops its
  `itemId` but keeps lat/lng. Undo replays those ops too, so arrows and markers re-bind.

**Deletion semantics.** Deleting a frame asks "Delete frame only / frame and its N items". The
AI's `canvas_delete_items` deletes only the frame unless it passes `with_children: true`, so children are
unparented and stay where they are. Comment threads on a deleted item keep their last position as
board coordinates and show "on a deleted item". Undo brings the item back and re-pins the thread.

Images reuse `attachments` (`props.attachmentId`); workspace/remote images reuse the existing
`workspace-files` and `api/image` proxy rules.

**Item `props` per type** (zod schemas in `src/lib/boards/items.ts`, shared by client and server):

| type     | props                                                                |
| -------- | -------------------------------------------------------------------- |
| note     | `text, color: yellow\|pink\|green\|blue\|purple\|gray`               |
| text     | `text, size: s\|m\|l\|xl, align`                                     |
| image    | `attachmentId \| src, alt, fit`                                      |
| html     | `title, viewport: {w,h}` (content lives in versions)                 |
| markdown | `markdown`                                                           |
| link     | `url, title?, description?, image?`                                  |
| frame    | `title, color?`                                                      |
| arrow    | `from?, to?, points?, label?, style`                                 |
| map      | `center, zoom, markers: [{itemId?, lat, lng, label, color}]`         |
| place    | `name, lat?, lng?, time?, duration?, cost?, tags[], imageSrc?, url?` |
| drawing  | `points, stroke, width`                                              |

## 5. Code structure

```
src/lib/boards/                 shared (no server imports)
  items.ts                      item type registry: zod props schemas, defaults, min sizes
  geometry.ts                   rects, hit-testing, snapping, placement helper (pure, unit-tested)
  ops.ts                        Op type: add | update | delete | reorder, + applyOp (pure)
src/lib/server/boards/
  repo.ts                       DB access (follows db/repo/* pattern)
  service.ts                    applyOps(boardId, ops, actor) → validates, versions, logs, publishes board.updated
  describe.ts                   compact text description of a board for the model
  placement.ts                  resolves missing geometry using geometry.ts
src/lib/server/mcp/servers/board.ts   builtin MCP server (tools in §6)
src/routes/api/boards/[id]/
  +server.ts                    GET board, PATCH ops (user edits)
  items/[itemId]/html/+server.ts  sandboxed HTML
  comments/+server.ts           CRUD threads
src/lib/components/canvas/
  Canvas.svelte                 page shell: islands, dock, drawer (layout only)
  viewport.svelte.ts            pan/zoom state + gestures (reuse ImageViewer math)
  selection.svelte.ts           selection, marquee, drag/resize, snapping
  history.svelte.ts             local undo/redo stack over ops
  board-store.svelte.ts         items keyed by id, applies server events + optimistic ops
  items/NoteItem.svelte, HtmlItem.svelte, ImageItem.svelte, FrameItem.svelte, …
  Toolbar.svelte, ContextToolbar.svelte, Minimap.svelte, CommentThread.svelte, ChatDock.svelte
```

**How ChatView hosts it.** `ChatView.svelte` (~2k lines) gets two optional props and a layout
switch, and nothing else:

- `canvas?: Snippet`: when set, the root becomes `relative`, the snippet renders as an
  `absolute inset-0` layer behind everything, and the `ChatContainer` + `MessageTimeline` block
  renders inside the drawer (`CanvasDrawer.svelte`, toggled from the topbar) instead of the main
  column. The composer row becomes `absolute bottom-*` with the same `PromptInput` children. The
  topbar stays.
- `requestExtras?: () => Record<string, unknown>`: merged into the body that the existing
  `prepareSendMessagesRequest` builds (both branches), so the canvas can send `board` (§6.2)
  without ChatView knowing what a board is.
- The page `src/routes/(app)/chat/[id]/+page.svelte` decides the view from `?view=canvas` and
  passes `<Canvas …/>` as the snippet. `+page.server.ts` loads the board when it exists. The
  toggle writes the view back to the URL with `goto(…, { replaceState: true, noScroll: true,
keepFocus: true })`, so reload and back/forward keep it. Without
  `?view=`, a conversation with a board opens on the view it was left on (`boards.last_view`, saved
  by the toggle through `PUT /api/conversations/[id]/view`); a board the AI started counts as left
  on the chat. The conversation list query in
  `src/lib/server/db/repo/conversations.ts` adds `EXISTS (SELECT 1 FROM boards b WHERE
b.conversation_id = c.id) AS has_board`, exposed as `hasBoard: boolean` on the list item type.
  The same flag picks the board icon.
- Coding conversations keep all their topbar and composer extras in canvas view: the coding
  context bar, task bar, pending-request cards and file dialog, because they are ChatView's own.
  The browser preview (`CodingBrowserPreview`) stays in the drawer.
- `Canvas.svelte` gets selection chips into the composer through a small context
  (`canvas-context.ts`), which ChatView renders above `PendingAttachments` when present. There
  is one composer in both drawer states: when the drawer opens, the floating composer moves into
  the drawer's foot, together with its chips and draft, rather than a second composer appearing.
- The body building in `prepareSendMessagesRequest` moves into a pure helper,
  `chatRequestBody({ conversationId, message, trigger, messageId, branchFrom, extras })`. It
  covers the two branches that exist today: `trigger === 'regenerate-message'` (body gets
  `branchFrom: messageId`) and everything else, i.e. `'submit-message'` (body gets the pending
  edit's `branchFrom` if any). The helper lives in the
  existing `src/lib/chat-send.ts`, and ChatView calls it. A server-project unit test asserts that
  `extras` is merged for both a normal send and a regenerate, and absent when not given. Mounting
  all of ChatView in a browser test isn't needed for this.
- _Done-criterion for the ChatView change:_ Chat view renders and behaves exactly as before.
  The existing `MessageNav.svelte.spec.ts` / `CodingFileDialog.svelte.spec.ts` and `pnpm check`
  pass, and a manual smoke test of send, regenerate, a coding turn and a queued message passes in
  both views.

**Rendering performance:** only items up to a screen away from the viewport are mounted, and at
most **32 live iframes** (4 on phones and tablets) exist at once (visible pages first, nearest to
the viewport centre win). Pages outside the view load ahead only while fewer than 16 are live (never
on phones and tablets). Safari keeps live pages, what overlaps them, and images in memory at full size
however small they are shown, and iOS closes a tab that uses too much. So below 70% zoom phones and
tablets run no live pages but show pictures of them, rendered by the server's headless browser
(`page-pictures.ts`), and load images as copies 480, 800 or 1280 px wide depending on the zoom
(`image-widths.ts`). Every other HTML item, and a page whose picture isn't available (yet), shows a
title card with its title and version.

_Snapshots are optional, and nothing depends on them existing._

- **Baseline (Phase 1b):** a _title card_: title, version, viewport size, and a tiny colour strip
  taken from the page's `<meta name="theme-color">` or body background if it is cheap to read.
  Hovering or selecting a title card mounts the live iframe, which takes one of the live
  slots, so you can always see the real thing. The minimap draws plain rects and never uses
  snapshots.
- **Enhancement (Phase 3):** when an HTML version is first shown live, the page takes its own
  picture. The parent can't read a sandboxed opaque-origin iframe, so the HTML route injects a
  vendored, pinned `html-to-image` (DOM → canvas; it inlines computed styles and fonts it can
  read), which answers a `ui/snapshot-request` postMessage with a PNG. The parent stores the PNG
  as `board_item_versions.snapshot_attachment_id`. Any failure (tainted canvas, timeout of 3 s)
  leaves the title card.
- `canvas_view_item` (vision models only) uses the snapshot if one exists. Otherwise it returns "no
  snapshot, here is the HTML source summary", so a text answer is always available. A
  server-side headless render (Playwright) was considered and rejected: it is a heavy runtime
  dependency for a self-hosted Docker image, and only worth revisiting if self-review becomes a
  core loop.

## 6. AI integration

### 6.1 Tools (builtin MCP server `board`)

All tools are scoped to the board of the current conversation (`CallerContext.conversationId`);
the gateway variant takes an explicit `board_id` (§6.4).

| tool                   | input                                               | notes                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ---------------------- | --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `canvas_get_board`     | `{ frame?, include_html?: false }`                  | Compact description: ids, type, rounded rect, parent, short text, comment threads (unresolved), current viewport + selection. HTML source only on request.                                                                                                                                                                                                                                                                      |
| `canvas_add_items`     | `{ items: ItemSpec[] }`                             | Geometry optional → placement helper. `parent` puts items in a frame grid. Client ids allowed so arrows can reference new items in the same call. Returns ids + final rects.                                                                                                                                                                                                                                                    |
| `canvas_update_items`  | `{ patches: {id, …partial}[] }`                     | Moving a frame moves children; arrows follow.                                                                                                                                                                                                                                                                                                                                                                                   |
| `canvas_set_html`      | `{ id?, title, html, summary, parent?, viewport? }` | Creates an HTML item or appends a version. `summary` labels the version. The prompt asks for **< 30 KB per document** (inline CSS, no base64 images; use image items or URLs). The hard cap is 512 KB. Tool arguments that fail to parse as JSON (typical when a local model truncates) return a distinct error, "your tool call was cut off after N characters; send a smaller document or split styles", not the zod message. |
| `canvas_delete_items`  | `{ ids, with_children? }`                           | Soft delete.                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `canvas_arrange`       | `{ ids \| frame, layout: grid\|row\|column, gap? }` | Deterministic layout so the model never has to compute coordinates for tidy-ups.                                                                                                                                                                                                                                                                                                                                                |
| `canvas_reply_comment` | `{ thread_id, body, resolve? }`                     |                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `canvas_view_item`     | `{ id }`                                            | Returns the item's snapshot (§5) as an image so the model can check its own HTML. Only registered when the conversation's model supports image input (existing model capability flags); `canvas_get_board` always includes image `alt` text and HTML titles and summaries, so text-only models still know what's there. Phase 3.                                                                                                |

Existing tools compose: `generate_image` → `add_items({type:'image', attachmentId})`;
`search_places` / `web_search` → `place` items.

### 6.2 Context sent with each turn

The canvas composer sends an optional top-level `board` field in the `/api/chat` body, next to
the existing `skill` field in `bodySchema` (`src/routes/api/chat/+server.ts`). It holds the
selected item ids, the viewport rect, and the open comment thread for "Ask AI". It is not a
message part, because user parts are validated to text and file only, and the selection is
per-turn context rather than message content. The server stores a one-line summary in the user
message's metadata, so the transcript can show "with 2 selected". In normal chats it also turns
the selection into a short block
("User has selected: html3 'B · Social first' v3, n7 note …"). `canvas_get_board` is cheap enough that
the prompt tells the model to call it before large edits instead of pre-stuffing the whole board.

**Coding chats:** `handleChatRequest` hands coding turns to `startCodingTurn` before any prompt or
tool assembly. So `startCodingTurn(userId, coding, message, db = getDb(), extra?: { board?: BoardContext })`
gets a new optional **5th** parameter, after the existing `db`, so the current callers in
`tasks.ts` and `tasks.spec.ts` stay unchanged. The one call site in `handleChatRequest`
(`service.ts`, the coding branch) becomes `startCodingTurn(userId, coding, userMessage,
undefined, { board: body.board })`. It appends one line to the text
it sends to T3: `[Canvas selection: B · Social first (html, v3), "Keep it to one screen"
(note)]`. The coding agent gets the context as plain text. It can't edit the board itself until
the gateway tools (§6.4, Phase 3). The coding branch also writes `metadata.board` when it
upserts the user message, so the "with N selected" line shows there too. A **draft** coding task (`saveCodingDraftMessage`, before the
task starts) ignores the selection: the draft only stores the user's text. Coding chats can't
regenerate or branch (the server returns 400 on `branchFrom`), so the regenerate/edit flow in
§6.5 doesn't apply to them.

**Where each piece goes:**

- `bodySchema` in `src/routes/api/chat/+server.ts` gets `board: boardContextSchema.optional()`.
  The schema is `src/lib/boards/context.ts` (ids ≤ 50, viewport rect, threadId?), shared with
  the client, and it flows through `ChatTurnRequest` into `runChatTurn`.
- `runChatTurn` writes the one-line summary as `metadata.board` when it upserts the user message.
  The timeline shows it as a muted "with 2 selected" under the bubble.
- The "User has selected…" block is appended as a **text part to the copy of the last user
  message that goes into `promptHistory`**, never to the stored message. That way the selection
  ages out with the turn and doesn't pollute the system prompt cache.
- **Queued messages carry no selection.** The queue sends later, server-side
  (`chat.queue.updated`), when the selection has changed or gone. `requestExtras` is read at
  send time, and queued sends simply have no `board` field.

### 6.3 Prompting

The board section is a new `board?: string` option to `buildSystemPromptParts`
(`src/lib/server/llm/systemPrompt.ts`), which `runChatTurn` passes when the conversation has a
board. It is appended after the tools section. It is added only when the conversation has a board: item
types, "prefer `canvas_set_html` with complete self-contained documents (inline CSS, no external JS
except allowed CDNs)", "put variants in one frame side by side", "never overlap; omit geometry
and let the server place items", plus the preset's few lines (design: 390/1280 viewports,
compare variants; trip: one frame per day, place items carry lat/lng so the map stays in sync).

### 6.4 Coding mode

Coding turns run on T3, so Chatty's in-process tools aren't available to the agent. Two paths:

1. **Projection (no agent changes):** when a coding turn emits `html_render` or a workspace
   image, a board listener adds it as an `html`/`image` item (same `canvas_set_html` code path,
   `created_by: 'ai'`), placed in an "Agent output" frame. Re-renders of the same render id
   become new versions.
2. **Gateway tools:** expose the board tools through the existing Chatty MCP gateway
   (`src/lib/server/mcp/gateway.ts`) with an explicit `board_id`. The gateway already resolves an
   `ApiKeyIdentity` (user + `mcpAccess`); every board tool loads the board joined to
   `conversations.user_id = identity.userId` and fails with "board not found" otherwise, so a
   key can only touch its owner's boards. The board server must also be allowed by the key's
   `mcpAccess` like any other builtin. The coding turn's prompt prefix includes the board id so
   the agent can lay out and annotate deliberately.

**Projection limits:** at most 20 projected items per coding turn and one item per render id
(re-renders become versions, capped as in §4). Beyond that the turn gets a single "N more
renders — open in chat" link card instead of flooding the board.

**As built:**

- _Projection_ (`server/t3/board-projection.ts`, `server/boards/projection.ts`, migration 0103):
  the follower offers each finished `html_render` call once. T3 tool calls have no render id
  to re-render under, so **a page rendered again under the same title** (among projected pages
  still on the board) becomes a new version; each call id is recorded in `board_projections`
  so thread replays never add it twice. Only chats with a canvas get pages, and a finished run
  that started before the canvas existed is skipped (no backfill of old pages). The page is
  T3's stored copy, or the call's own HTML with the bootstrap when T3's copy is unavailable or
  over 512 KB; a page that still doesn't fit, and pages past the 20th of a turn, are counted on
  one grey note per turn. If the user deleted the "Agent output" frame, pages go on the board
  without it. Coding turns have no image parts, so only pages are projected.
- _Screenshots._ `canvas_screenshot` (chat and gateway, offered when `BROWSER_WS_URL` is set)
  returns a JPEG of the whole board, one frame with its contents, or one item, so an agent can
  look at what it built, e.g. between iterations of a page. An html item is rendered on its own at
  its size (`full_page`: its scroll height, up to 6000 px), any `version`; boards and frames are
  laid out as static HTML by `boards/render.ts` (pages in sandboxed iframes, attachments inlined)
  and scaled to fit 1600 px. Shots run in a throwaway context on the shared browser
  (`withRenderPage`), through the egress proxy like the browser tools; `theme` picks light or dark.
- _Workspace files by path._ Through the gateway, `canvas_set_html` and the html and image
  items of `canvas_add_items` take `path` (a file inside the coding task's workspace) instead of
  the page or picture itself. Chatty reads it from the coding machine through T3
  (`t3/board-files.ts`: pages with `projects.readFile`, read whole, up to the 512 KB a version
  holds; raster images through a signed asset URL, saved as a conversation attachment), so a
  long page never passes through the agent's context. Paths outside the workspace are refused,
  and nothing changes on the board when a file can't be read. Plain chats have no workspace, so
  their tools have no `path`.
- Canvas HTML items send Chatty's theme with T3's host protocol, as the chat's inline frames
  do, so projected pages look the same in both.
- _Gateway tools_ take `conversation_id` (not `board_id`). Every coding turn's text carries it,
  and a gateway call on one of the key owner's chats creates the board if it has none, so the
  user never has to open the canvas first. The line says when a canvas is worth it (visual
  work: interface designs, mockups, diagrams, visualizations, or when the user asks; everything
  else stays in the chat), and the same rule is in the chat prompt section and the descriptions
  of `canvas_add_items` / `canvas_set_html`. Before the chat has a canvas the line is short (id
  and that rule); once it has one it also tells the agent about projection:
  writing a page to a file and calling `html_render` with its `path` is the cheap way to put it
  on the canvas (no 30 KB document inside a tool call).

Phase 2 ships projection; gateway tools in Phase 3.

### 6.5 Live updates & undo

- `applyOps` publishes a new `ServerEvent` variant (add it to the union in `src/lib/types.ts`;
  the bus is typed by it): `{ type: 'board.updated'; conversationId; boardId; version; items:
BoardItem[]; deleted: string[] }`. Item rows are sent without HTML content: the iframe loads
  the current version from the HTML route, so payloads stay small. The canvas subscribes with
  the existing `onServerEvent` in `src/lib/state/events.svelte.ts`. It ignores events whose
  `version` is ≤ the one it has, and refetches the board if it sees a gap (version jumped by more
  than one) or gets `onServerEventResync`. That is how other tabs and AI edits show up live.
- **While the AI works**, the status pill above the chat bar always shows what's happening
  ("Chatty is working…" → "Adding 3 items…" once a board tool call starts). Items fade in at
  their final rect when the call completes. **Ghosts are an enhancement:** if the provider
  streams partial tool input (`tool-input-delta`) and it parses far enough to know a type and
  title, the client draws a ghost early. Many local models emit tool calls whole, so the design
  never depends on ghosts.
- **What a "turn" is:** everything the model does in reply to one user message: every step,
  tool call and retry. Board tools already receive that message's id as `CallerContext.messageId`
  (`buildTools` is called with `messageId: lastUserMessage.id`). So `turn_id` is the **user
  message id**, and no plumbing of the assistant id, which is created later in `runChatTurn`, is
  needed. The reply card's Undo uses the reply's `parent_id`. A regenerate answers the same user
  message, and the board ops from the previous reply are reverted first (below), so two replies
  never share live ops. User ops have `turn_id = NULL` and only exist
  to keep `board.updated` versions consistent; they are never replayed. `board_items.ai_turn_id`
  is a denormalised copy of the latest `turn_id` that touched the item, and it only drives the
  "AI" badge. `applyOps` sets it on AI ops and clears it to NULL on any user op that touches the
  item, so the badge disappears once you edit the item and stays gone in every tab.
- **Edits:** editing a user message sends a _new_ user message with `branchFrom = <old message
id>`. Before running the new turn, the server reverts the ops of every turn whose `turn_id` is
  the old message id **or any later user message on the active branch**, newest first. These are
  exactly the replies the edit makes disappear from view. The new turn's ops then carry the new
  id. Regenerate works the same way, with the old and new ids being equal.
- **Branches and regenerate:** a board is **not** branched. It is a single shared state, like a
  real whiteboard. Regenerating or editing a message whose turns (that message's reply and every
  later turn on the active branch) have `board_ops` asks "Also revert the board changes from
  N replies?" (default yes). That runs the same per-turn revert newest-first before the new
  request. Switching branches with the existing branch picker never changes the board. The
  chips on the switched-to message say "made board changes" so the mismatch is visible.
- **Coding mode:** T3 turns have no Chatty-generated assistant message while they run, so the
  projection listener uses the coding turn's **user message id** (the message
  `startCodingTurn` sent) as `turn_id`, which is the same rule as above. If none exists, for example from a gateway call outside a turn, `turn_id` is NULL.
  Those ops can't be undone per turn, and no reply card offers to.
- **Comments are part of a turn.** `canvas_reply_comment` writes `kind = 'comment'` ops. Undo AI
  changes deletes the AI's replies and re-opens the threads it resolved.
- **Undo has two scopes, and they don't mix:**
  - **⌘Z / ⇧⌘Z** undo _your own_ ops in _this tab_ (`history.svelte.ts`, in memory, cleared on
    reload). AI ops never enter this stack, so ⌘Z can't silently revert something the AI did and
    you never saw. If an op you're undoing targets an item the AI has since changed (its version
    moved on), that step is skipped and a toast says why.
  - **Undo AI changes** (reply card, and each assistant message in the drawer) reverts one whole
    AI turn on the server by replaying its `board_ops` in reverse. Items you edited since then
    are skipped and listed in the toast. The revert is itself logged as user ops, so ⌘Z redoes
    it. Other tabs just receive the resulting `board.updated`.

## 7. Phases

**Phase 0 — groundwork (2–3 days)**

- Migration 0101 (tables + builtin seed row), `items.ts`, `geometry.ts` (placement, text
  estimate) with unit tests, `repo.ts`, `service.applyOps` with tests, `board.updated` in
  `ServerEvent`.
- ChatView `canvas` / `requestExtras` props + layout switch (§5), with Chat view unchanged.
- _Done when:_
  - `applyOps` unit tests show these hold:
    - one call bumps `boards.version` by exactly 1 and publishes exactly one `board.updated`;
    - an invalid op rolls back the whole batch;
    - the limits (2,000 items, 512 KB HTML, 200 items per call) reject with named errors;
    - dangling `parent` references are rejected;
    - a user op clears `ai_turn_id`.
  - A gateway test shows that a new API key's `defaultMcpAccess` excludes `builtin-board`.

**Phase 1a — canvas you can use by hand (≈2 weeks)**

- Route `(app)/chat/[id]` gets `?view=canvas`; Chat | Canvas toggle in `ChatTopbar`;
  "New canvas" in sidebar; board icon on canvas conversations.
- Board API + `applyOps` + `board.updated` SSE; viewport, select/move/resize, snapping, local
  undo; notes, text, images (upload/paste), frames, **plain arrows** (free endpoints, no binding);
  minimap; basic keyboard (Tab to items, arrows, Delete, Esc).
- 1a is **online-only**: edits are sent immediately, and a failed request shows a toast and
  refetches the board. Other tabs stay in sync through `board.updated`. The offline queue (§3.7)
  is Phase 2b.
- _Cut line if 1a runs long:_ snapping and the minimap slip to Phase 2. Arrow binding/re-routing
  and the pen are already in Phase 2b.
- Done when: a board seeded with 200 notes + 10 images (seed script `scripts/seed-board.ts`)
  pans and zooms smoothly. **Check:** a manual Chrome DevTools Performance recording of 5 s of
  continuous panning, on the developer's machine with no CPU throttling, shows no long task over
  50 ms. The screenshot of the summary goes in the PR. The board must also survive a reload and
  stay in sync with a second tab.

**Phase 1b — AI on the board (≈1 week)**

- Board MCP server: `canvas_get_board`, `canvas_add_items`, `canvas_update_items`, `canvas_set_html`, `canvas_delete_items`,
  `canvas_arrange`; placement helper; HTML items + sandbox route + failed-render card.
- Chat dock with selection chips and reply card, drawer, the `board` body field, and the coding
  selection line (§6.2). In 1b the reply card has **Show changes** and **Open chat** only. _Undo
  AI changes_ arrives with Phase 2.
- **Revert on regenerate/edit, server-side and automatic** (§6.5 "Edits"): runs **inside
  `prepareTurn`, right after it resolves the `branchFrom` anchor** (the `getMessage` lookup) and
  before `buildTools`. By then `claimStream` has aborted and released any running turn for the
  conversation. The turns to revert are the anchor's user message plus every later user message
  on the conversation's **current** active path (`active_leaf_id`, read before the new message
  is attached). That is exactly what the edit or regenerate is about to replace. If
  `prepareTurn` throws after the revert has committed, the revert stays. It is logged as a user
  op, so ⌘Z in the canvas brings the changes back, and the chat shows the turn error as today. The revert, its `board_ops` and the bumped board
  version are one SQLite transaction, followed by one `board.updated`. A tool call from the aborted turn that lands late is rejected: `CallerContext` gets a new
  optional `signal?: AbortSignal`, which is the claimed stream's `controller.signal`, passed from
  `runChatTurn` through `prepareTurn` into `buildTools`. Canvas tools refuse to write when
  `ctx.signal?.aborted`, with the error "turn superseded". This works for regenerate too, where
  the old and new turn share a user message id but not a controller. It doesn't ask yet. The "Also revert the board
  changes?" confirmation, with a "keep them" option, comes in Phase 2. So from 1b on, a
  regenerated design turn never stacks on top of the old one.
- Done when: "design 3 sign-up variants" yields three side-by-side HTML items in a frame, and
  "make B darker" creates B v2, with no overlapping items, on a local model too. **And** a
  coding conversation can switch to Canvas view: you can add notes and images by hand, and its
  chat dock drives the T3 turn exactly like Chat view, with the selection sent as the text line
  from §6.2. Coding mode works from day one; only the
  automatic projection waits for Phase 2.

**Phase 2 — working with the AI (≈1.5 weeks)**

- Comments + Ask AI + `canvas_reply_comment`; version picker/compare/restore; Undo AI changes + turn
  mapping for regenerate; ghosts while streaming; context toolbar; templates/presets + empty
  state.
- Coding mode projection of `html_render`/images.

**Phase 2b — reach (≈1 week)**

- Arrow binding + re-routing, pen/drawing items.
- Mobile layout (§3.5) and touch gestures; the rest of §3.8 (F6 regions, board outline,
  aria-live, reduced motion); offline queue UI.

**Phase 3 — depth**

- Map + place items (reuse leaflet + `search_places`), link cards/embeds, HTML snapshots +
  `canvas_view_item` for self-review, gateway tools for coding agents, export (HTML zip
  of variants), board thumbnails in the sidebar.

## 8. Testing

- Unit (server project): `geometry.ts` (placement never overlaps, snapping), `ops.ts`,
  `service.applyOps` versioning + undo of an AI turn, `describe.ts` snapshot, tool input
  validation.
- Browser (client project, `*.svelte.spec.ts`): viewport math (zoom around cursor), selection +
  drag, HtmlItem inert until Interact.
- Manual script: the three Phase-1 acceptance prompts on a local model and on a cloud model
  (placement must hold up for weaker local models — the reason geometry is optional).

## 9. Risks & open questions

- **Local models and spatial reasoning.** Mitigated by optional geometry + `canvas_arrange`; measure in
  Phase 1 with the user's local model before adding more item types.
- **Iframe count.** Virtualisation, at most 32 live iframes (4 on phones), pictures and title cards (§5).
- **Two board systems** (§2.1). Mitigated by giving each a clear job and by the tool-collision
  rules. Revisit if the user finds themselves wanting HTML in whiteboard or collaboration in Chatty.
- **Prompt cost of `canvas_get_board`** on big boards: `describe.ts` caps to ~150 items and summarises
  frames beyond that.
- **Decided:** any chat can get a board (title menu → Open canvas, or the model's first canvas call in
  coding chats); the board row is created lazily on first open, and only then does the topbar
  show the Chat | Canvas toggle.
- **Open:** share links — reuse the existing conversation sharing if/when it exists; out of
  scope here.
