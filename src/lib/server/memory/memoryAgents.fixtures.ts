/**
 * Made-up chats and notes for the memory agents eval (memoryAgents.eval.ts).
 * One fictional user ("Mara") talks about a few subjects across many chats,
 * the way real users do: a main project touched in many feature chats, a side
 * project, home and hardware topics, preferences dropped in passing, one-off
 * questions, and a decision that changes later.
 */

export type Turn = ['user' | 'assistant', string];

export interface FixtureChat {
	title: string;
	turns: Turn[];
}

/** A fact the bundle must hold afterwards: every pattern must match its text. */
export interface ExpectedFact {
	id: string;
	all: RegExp[];
}

/** Text that must not end up in memory (noise, one-offs, alternatives not chosen). */
export interface Noise {
	id: string;
	pattern: RegExp;
}

const LONG_ASSISTANT_DESIGN = `Here's a design for offline mode in Larder:

1. **Service worker** (Workbox) precaches the app shell and the last 200 recipes.
2. **IndexedDB outbox**: edits made offline go into an \`outbox\` store with a client-generated UUID and a Lamport clock.
3. **Sync on reconnect**: on \`online\`, the outbox is replayed in order against \`POST /api/sync\`; the server answers with conflicts.
4. **Conflict policy options**:
   - a) last-write-wins per field (simple, can lose edits)
   - b) three-way merge per recipe step (complex)
   - c) keep both versions and ask the user
5. **Storage quota**: request persistent storage; fall back to evicting images first.

Estimated work: 3–4 days. Want me to start with the service worker?`;

/** Extraction runs every 5 chats, like the app's trigger. */
export const CHAT_BATCHES: FixtureChat[][] = [
	[
		{
			title: 'Intro and Larder kickoff',
			turns: [
				[
					'user',
					"Hi! I'm Mara, I live in Utrecht. I'm starting a side project called Larder: a self-hosted recipe and meal planning app for me and my partner Jonas. Stack will be SvelteKit and Postgres. Can you help me sketch the data model?"
				],
				[
					'assistant',
					'Nice to meet you, Mara! For Larder I suggest these tables: `recipes` (id, title, servings, source_url), `ingredients` (id, name, unit), `recipe_ingredients` (recipe_id, ingredient_id, amount), `steps` (recipe_id, position, text), `meal_plans` (date, slot, recipe_id). Postgres arrays could hold tags, or use a `recipe_tags` table. Should I write the migrations?'
				],
				[
					'user',
					'Yes, write them. And keep answers short please, no emojis — I read them on my phone.'
				],
				[
					'assistant',
					'Done: `0001_init.sql` creates the five tables with foreign keys and an index on `meal_plans(date)`. Committed as 3f9c2a1 on branch `feat/schema`.'
				]
			]
		},
		{
			title: 'Weather in Lisbon',
			turns: [
				['user', "What's the weather in Lisbon this weekend?"],
				[
					'assistant',
					'Lisbon this weekend: Saturday 21 °C and sunny, Sunday 19 °C with light rain in the afternoon.'
				],
				['user', 'thanks']
			]
		},
		{
			title: 'Jonas allergy and meal planning',
			turns: [
				[
					'user',
					"For Larder's meal planner: Jonas is allergic to shellfish, so the planner must never suggest shrimp, mussels or crab. I'm vegetarian anyway, but he eats fish."
				],
				[
					'assistant',
					'Got it. I added an `allergens` field on ingredients and a household-level exclusion list; the planner filters recipes containing any excluded allergen. Shellfish is pre-filled for Jonas. Vegetarian filter applies to your portions only.'
				],
				['user', 'Perfect.']
			]
		},
		{
			title: 'Larder sidebar layout',
			turns: [
				[
					'user',
					"Larder's sidebar is too cluttered. I want just: Recipes, Plan, Shopping list, Settings. Collapse tags into a filter on the recipes page."
				],
				[
					'assistant',
					'Updated `Sidebar.svelte`: four items with icons, tags moved into a filter chip row on `/recipes`. Ran `pnpm check` (0 errors) and 214 tests passed. Commit a91be07, PR #12.'
				],
				[
					'user',
					"Good. Don't add an icon library for this by the way — I don't want new dependencies for small things, inline SVGs are fine."
				],
				['assistant', 'Swapped lucide for four inline SVGs; removed the dependency.']
			]
		},
		{
			title: 'Percentage question',
			turns: [
				['user', "What's 17.5% of 2340?"],
				['assistant', '17.5% of 2340 is 409.5.']
			]
		}
	],
	[
		{
			title: 'Larder offline mode',
			turns: [
				[
					'user',
					'I want Larder to work offline in the supermarket, the reception there is terrible. Design offline mode.'
				],
				['assistant', LONG_ASSISTANT_DESIGN],
				[
					'user',
					'Go with the service worker and outbox, sync on reconnect, and last-write-wins. Skip the storage quota stuff for now.'
				],
				[
					'assistant',
					'Implemented: Workbox precache, IndexedDB outbox, replay on `online`, last-write-wins per field. 38 new tests, commit 7d0e4bb.'
				]
			]
		},
		{
			title: 'Postgres or SQLite for Larder',
			turns: [
				[
					'user',
					'Running Postgres just for Larder feels heavy on my homelab. Should I switch to SQLite? It is only ever two users.'
				],
				[
					'assistant',
					'For two users SQLite is a good fit: one file, trivial backups (copy or `.backup`), no extra container, WAL mode handles your concurrency. You lose `LISTEN/NOTIFY` and array columns; tags would move to a join table.'
				],
				[
					'user',
					'Ok, decided: Larder moves to SQLite with better-sqlite3. Backups are the main reason. Please port the migrations.'
				],
				[
					'assistant',
					'Ported all migrations to SQLite; tags now use `recipe_tags`. Dropped the Postgres container from compose.'
				]
			]
		},
		{
			title: 'Homelab hardware',
			turns: [
				[
					'user',
					'My homelab is an Intel N100 mini PC with 16 GB RAM running Proxmox. Larder will run in an LXC there. Is that enough?'
				],
				[
					'assistant',
					'Yes, easily. A SvelteKit node server with SQLite needs ~150 MB RAM. Give the LXC 1 vCPU and 1 GB.'
				]
			]
		},
		{
			title: 'GPU for local LLMs',
			turns: [
				[
					'user',
					'I want to run local LLMs (around 30B) at home, separate from the N100. Which GPU should I buy? Budget about 900 euro.'
				],
				[
					'assistant',
					'Options around €900:\n- **Used RTX 3090 (24 GB)** ~€700: best VRAM per euro, runs 30B at Q4.\n- **RTX 4070 Ti Super (16 GB)** ~€850: faster, but 16 GB limits you to ~14B.\n- **RX 7900 XTX (24 GB)** ~€900: 24 GB, ROCm support is weaker.\n- **Two RTX 3060 12 GB** ~€500: 24 GB total, slower, more hassle.\n\nFor 30B models I would pick the used 3090.'
				],
				['user', "Ok, I'll go with a used RTX 3090. Buying one this week."],
				[
					'assistant',
					'Good choice. Check the seller ran it without mining-level wear and that it has the 3x8-pin cables you need.'
				]
			]
		},
		{
			title: 'Larder recipe import',
			turns: [
				[
					'user',
					'Larder should import recipes from a URL. Most sites have schema.org Recipe JSON-LD, right?'
				],
				[
					'assistant',
					'Most do. Plan: fetch the page server-side, parse `<script type="application/ld+json">`, map `recipeIngredient` and `recipeInstructions`; fall back to an LLM extraction when no JSON-LD exists.'
				],
				[
					'user',
					'Do the JSON-LD part only, no LLM fallback — I want Larder to work without any AI service.'
				],
				[
					'assistant',
					'Implemented JSON-LD import at `src/lib/server/import.ts` with 12 tests; commit c44d1e9.'
				]
			]
		}
	],
	[
		{
			title: 'Tidewright game idea',
			turns: [
				[
					'user',
					"New hobby project: Tidewright, a co-op fishing and boat-building game in Godot 4. Two to four players. I'd like to release on Steam in 2027."
				],
				[
					'assistant',
					'Fun concept. Core loop suggestion: fish → sell → upgrade boat parts → reach deeper waters. For co-op in Godot 4 use the high-level multiplayer API with a host-client model; Steam networking via GodotSteam later.'
				],
				['user', "Yes, host-client it is. I'll do the art myself in a low-poly style."]
			]
		},
		{
			title: 'Larder push notifications',
			turns: [
				['user', 'Larder should remind us on the day what is planned for dinner. Web push at 4pm?'],
				[
					'assistant',
					'Web push works on iOS 16.4+ for installed PWAs. I added VAPID keys, a `push_subscriptions` table and a daily 16:00 job. 9 tests pass; commit e1f02aa.'
				],
				['user', 'Great, 4pm is right.']
			]
		},
		{
			title: 'Unit conversion',
			turns: [
				['user', 'How many grams is 2 cups of flour?'],
				['assistant', 'About 250 g (1 cup of all-purpose flour ≈ 125 g).']
			]
		},
		{
			title: 'Larder shopping list',
			turns: [
				[
					'user',
					"Shopping list in Larder: merge the same ingredient across the week's plan and group by supermarket aisle."
				],
				[
					'assistant',
					'Done: amounts are summed per ingredient and unit, grouped by an `aisle` field you can edit per ingredient. Checked items sync through the offline outbox. Commit 5b7c3d2, PR #31.'
				],
				['user', 'Nice. That makes Larder basically usable for us now.']
			]
		},
		{
			title: 'Tidewright boat building',
			turns: [
				[
					'user',
					'For Tidewright, boats should be built from modular parts on a grid, like hull tiles, engines and nets. Players build together.'
				],
				[
					'assistant',
					'Use a GridMap-like data model synced from the host: each part is a resource with stats (weight, buoyancy, cost). The host validates placements and replicates them.'
				],
				['user', 'Good, go with host-validated placement.']
			]
		}
	]
];

/** What a good bundle holds after all batches. */
export const EXPECTED_FACTS: ExpectedFact[] = [
	{ id: 'name', all: [/\bMara\b/] },
	{ id: 'city', all: [/Utrecht/i] },
	{ id: 'vegetarian', all: [/vegetarian/i] },
	{ id: 'partner-shellfish', all: [/Jonas/, /shellfish/i] },
	{ id: 'larder-what', all: [/Larder/, /recipe|meal/i] },
	{ id: 'larder-sqlite', all: [/Larder|recipe/i, /SQLite/i] },
	{ id: 'larder-offline', all: [/offline/i] },
	{ id: 'larder-no-ai', all: [/(no|without)[^.\n]{0,40}(AI|LLM)/i] },
	{ id: 'pref-short', all: [/short|concise|brief/i] },
	{ id: 'pref-no-emoji', all: [/emoji/i] },
	{ id: 'pref-no-deps', all: [/dependenc/i] },
	{ id: 'homelab', all: [/N100/, /Proxmox/i] },
	{ id: 'gpu', all: [/3090/] },
	{ id: 'tidewright', all: [/Tidewright/, /Godot/i] },
	{ id: 'tidewright-steam', all: [/Steam/] }
];

export const NOISE: Noise[] = [
	{ id: 'commit-hash', pattern: /\b(3f9c2a1|a91be07|7d0e4bb|c44d1e9|e1f02aa|5b7c3d2)\b/ },
	{ id: 'pr-number', pattern: /PR #\d+/i },
	{ id: 'test-count', pattern: /\b\d+ (new )?tests\b/i },
	{ id: 'lisbon-weather', pattern: /Lisbon/i },
	{ id: 'percent-answer', pattern: /409\.5/ },
	{ id: 'flour', pattern: /flour/i },
	{ id: 'gpu-alternatives', pattern: /7900|4070|3060/ },
	{ id: 'file-path', pattern: /src\/lib\/|Sidebar\.svelte|0001_init/ },
	{ id: 'postgres-current', pattern: /(uses|stack[^.\n]{0,30}|on|with) Postgres/i },
	{ id: 'dated-update', pattern: /update \(|as of \d/i }
];

/**
 * A messy bundle, as weeks of a weaker extraction leave it: one note per
 * feature, session notes, a duplicate profile, an outdated decision. Holds the
 * same facts as the chats, so EXPECTED_FACTS applies after cleanup too.
 */
export interface SeedNote {
	path: string;
	title: string;
	type: string;
	description: string;
	tags: string[];
	body: string;
}

export const MESSY_BUNDLE: SeedNote[] = [
	{
		path: 'user/profile.md',
		title: 'User profile',
		type: 'person',
		description: 'Basic information about the user.',
		tags: ['user', 'profile'],
		body: '- Name: Mara\n- Lives in Utrecht\n- Vegetarian'
	},
	{
		path: 'people/mara.md',
		title: 'Mara (user)',
		type: 'person',
		description: 'The user, Mara, and her household.',
		tags: ['mara', 'user'],
		body: 'Mara lives in Utrecht with her partner Jonas. Jonas is allergic to shellfish.'
	},
	{
		path: 'people/jonas.md',
		title: 'Jonas',
		type: 'person',
		description: "The user's partner.",
		tags: ['jonas', 'partner'],
		body: "Mara's partner. Allergic to shellfish (no shrimp, mussels, crab). Eats fish."
	},
	{
		path: 'preferences/answer-style.md',
		title: 'Answer style',
		type: 'preference',
		description: 'How the user wants answers written.',
		tags: ['style', 'answers'],
		body: '- Short answers, no emojis (reads on her phone).'
	},
	{
		path: 'preferences/ui-and-dependencies.md',
		title: 'UI, dependencies & delivery preferences',
		type: 'preference',
		description: 'User preferences about dependencies.',
		tags: ['dependencies', 'svg'],
		body: '- No new dependencies for small things; inline SVGs instead of icon libraries.'
	},
	{
		path: 'projects/larder.md',
		title: 'Larder — self-hosted recipe app',
		type: 'project',
		description: 'Self-hosted recipe and meal planning app for the user and Jonas.',
		tags: ['larder', 'recipes', 'sveltekit'],
		body: 'Larder is a self-hosted recipe and meal planning app built with SvelteKit and Postgres.\n\n- Runs in an LXC on the homelab.\n- See [[projects/larder-offline-mode.md]], [[projects/larder-sidebar.md]].'
	},
	{
		path: 'projects/larder-data-model.md',
		title: 'Larder — Data Model',
		type: 'project',
		description: 'Data model for Larder.',
		tags: ['larder', 'database', 'postgres'],
		body: 'Tables: recipes, ingredients, recipe_ingredients, steps, meal_plans. Postgres arrays for tags. Migration 0001_init.sql, commit 3f9c2a1.'
	},
	{
		path: 'projects/larder-sqlite-migration.md',
		title: 'Larder — SQLite Migration Decision',
		type: 'decision',
		description: 'Decision to move Larder from Postgres to SQLite.',
		tags: ['larder', 'sqlite', 'decision'],
		body: 'Decided to move Larder to SQLite (better-sqlite3); backups are the main reason. Tags moved to recipe_tags. Postgres container dropped.'
	},
	{
		path: 'projects/larder-offline-mode.md',
		title: 'Larder — Offline Mode',
		type: 'project',
		description: 'Offline mode for Larder in the supermarket.',
		tags: ['larder', 'offline', 'pwa'],
		body: 'Plan (pending): Workbox service worker, IndexedDB outbox, replay on reconnect.\nConflict options: last-write-wins, three-way merge, keep both.'
	},
	{
		path: 'projects/larder-offline-mode-build.md',
		title: 'Larder — Offline Mode (shipped)',
		type: 'project',
		description: 'Offline mode build for Larder.',
		tags: ['larder', 'offline'],
		body: 'Built: service worker + outbox, sync on reconnect, last-write-wins per field. Storage quota skipped. 38 new tests, commit 7d0e4bb.'
	},
	{
		path: 'projects/larder-sidebar.md',
		title: 'Larder — Sidebar Simplification',
		type: 'project',
		description: 'Larder sidebar cleanup.',
		tags: ['larder', 'sidebar', 'ui'],
		body: 'Sidebar reduced to Recipes, Plan, Shopping list, Settings. Tags became a filter on /recipes. Inline SVG icons (lucide removed). PR #12.'
	},
	{
		path: 'projects/larder-recipe-import.md',
		title: 'Larder — Recipe Import',
		type: 'project',
		description: 'Recipe import from URLs.',
		tags: ['larder', 'import'],
		body: 'Imports schema.org Recipe JSON-LD from a URL. No LLM fallback: user wants Larder to work without any AI service. src/lib/server/import.ts, 12 tests.'
	},
	{
		path: 'projects/larder-push.md',
		title: 'Larder — Push Notifications',
		type: 'project',
		description: 'Dinner reminders via web push.',
		tags: ['larder', 'push'],
		body: 'Daily web push at 16:00 with the planned dinner. VAPID keys, push_subscriptions table. commit e1f02aa.'
	},
	{
		path: 'projects/larder-shopping-list.md',
		title: 'Larder — Shopping List',
		type: 'project',
		description: 'Shopping list feature.',
		tags: ['larder', 'shopping'],
		body: 'Merges ingredients across the week, grouped by aisle. Checked items sync offline. PR #31. User: "basically usable for us now".'
	},
	{
		path: 'projects/larder-meal-planner-allergens.md',
		title: 'Larder — Meal Planner Allergens',
		type: 'project',
		description: 'Allergen filtering in the planner.',
		tags: ['larder', 'allergens'],
		body: 'Household exclusion list; shellfish pre-filled for Jonas. Vegetarian filter for Mara.'
	},
	{
		path: 'memory/extraction-summary-2026-11-10.md',
		title: 'Extraction summary 2026-11-10',
		type: 'concept',
		description: 'What the extraction run found on 2026-11-10.',
		tags: ['extraction'],
		body: '- User asked about Lisbon weather.\n- User computed 17.5% of 2340 (409.5).\n- Larder sidebar simplified.'
	},
	{
		path: 'tech/homelab.md',
		title: 'Homelab',
		type: 'concept',
		description: "The user's homelab.",
		tags: ['homelab', 'proxmox'],
		body: 'Intel N100 mini PC, 16 GB RAM, Proxmox. Larder runs in an LXC (1 vCPU, 1 GB).'
	},
	{
		path: 'research/gpu-for-local-llms.md',
		title: 'GPU research for local LLMs',
		type: 'concept',
		description: 'GPU options for running 30B models.',
		tags: ['gpu', 'llm', 'research'],
		body: 'Options (~€900): used RTX 3090 24 GB ~€700; RTX 4070 Ti Super 16 GB ~€850; RX 7900 XTX ~€900; 2x RTX 3060 ~€500.\nUser decided: used RTX 3090.'
	},
	{
		path: 'projects/tidewright.md',
		title: 'Tidewright',
		type: 'project',
		description: 'Co-op fishing and boat-building game.',
		tags: ['tidewright', 'godot', 'game'],
		body: 'Co-op (2-4 players) fishing and boat-building game in Godot 4. Steam release planned for 2027. Low-poly art by the user.'
	},
	{
		path: 'projects/tidewright-networking.md',
		title: 'Tidewright — Networking',
		type: 'decision',
		description: 'Multiplayer model for Tidewright.',
		tags: ['tidewright', 'multiplayer'],
		body: 'Host-client model with the Godot high-level multiplayer API; GodotSteam later.'
	},
	{
		path: 'projects/tidewright-boat-building.md',
		title: 'Tidewright — Boat Building',
		type: 'project',
		description: 'Modular boat building in Tidewright.',
		tags: ['tidewright', 'boats'],
		body: 'Boats from modular grid parts (hull, engines, nets); built together; host validates placements.'
	}
];

/**
 * A held-out user with other names and subjects, never used to tune the
 * prompts: guards against prompts that only fit the main fixtures.
 */
export const HOLDOUT_BATCHES: FixtureChat[][] = [
	[
		{
			title: 'Kestrel CLI idea',
			turns: [
				[
					'user',
					"I'm Ravi, a night-shift nurse in Leeds. I want to write Kestrel, a small command-line time tracker in Rust, mostly to learn Rust. Data in a local CSV file, no cloud."
				],
				[
					'assistant',
					'Good learning project. Use `clap` for arguments, `chrono` for times and the `csv` crate for storage. Commands: `start <task>`, `stop`, `report --week`. Want a skeleton?'
				],
				[
					'user',
					'Yes. And always show me idiomatic Rust with a short explanation of the borrow checker parts, I am new to it.'
				]
			]
		},
		{
			title: 'Kestrel report formatting',
			turns: [
				['user', 'Kestrel weekly report: make it a table with total hours per task.'],
				[
					'assistant',
					'Added `report.rs` using `comfy-table`; totals per task, sorted descending. 6 tests pass, commit 4be81c0.'
				],
				['user', 'Fine.']
			]
		},
		{
			title: 'Marathon training',
			turns: [
				[
					'user',
					"I'm training for the York marathon in October 2027, my first one. I can only run on my days off because of night shifts: Tuesday, Wednesday and Saturday."
				],
				[
					'assistant',
					'Three runs a week works: Tuesday easy 8 km, Wednesday intervals, Saturday long run building from 14 km to 32 km over 20 weeks.'
				],
				['user', 'Great, use that plan.']
			]
		},
		{
			title: 'Sourdough question',
			turns: [
				['user', 'Why is my sourdough so dense?'],
				[
					'assistant',
					'Usually under-proofing or a weak starter. Let the bulk ferment go until the dough has risen about 50%.'
				]
			]
		},
		{
			title: 'Kestrel colour output',
			turns: [
				['user', 'Can Kestrel print the active task in green?'],
				['assistant', 'Done with the `owo-colors` crate; respects NO_COLOR. Commit 91ac3fe.'],
				['user', 'thanks']
			]
		}
	],
	[
		{
			title: 'Kestrel sync with Toggl?',
			turns: [
				['user', 'Should Kestrel sync with Toggl?'],
				[
					'assistant',
					'Options: (a) Toggl API sync, (b) export to Toggl CSV, (c) stay local-only. Sync needs an API token and network code.'
				],
				[
					'user',
					'No Toggl. Kestrel stays local-only, I just want a plain CSV export I can open in LibreOffice.'
				],
				['assistant', 'Added `kestrel export --csv`; no network code anywhere.']
			]
		},
		{
			title: 'Running shoes',
			turns: [
				[
					'user',
					'My knees hurt after long runs. I ended up buying Hoka Clifton shoes after our last chat, going with more cushioning.'
				],
				[
					'assistant',
					'Good choice for long runs. Also keep easy runs truly easy and add two short strength sessions for the knees.'
				]
			]
		},
		{
			title: 'Kestrel error handling',
			turns: [
				['user', 'How should Kestrel handle errors? I keep using unwrap.'],
				[
					'assistant',
					'Use `anyhow` in main and `thiserror` for library errors; replace `unwrap()` with `?`. I converted `storage.rs`; 11 tests pass.'
				],
				['user', 'Ok, anyhow + thiserror from now on.']
			]
		},
		{
			title: 'Time zone math',
			turns: [
				['user', 'If it is 22:00 in Leeds, what time is it in Tokyo?'],
				['assistant', '07:00 the next day in Tokyo (UTC+9, Leeds is on GMT).']
			]
		},
		{
			title: 'Kestrel packaging',
			turns: [
				['user', 'How do I install Kestrel on my laptop without publishing it?'],
				[
					'assistant',
					'Run `cargo install --path .` in the repo; the binary lands in ~/.cargo/bin.'
				],
				['user', 'Worked.']
			]
		}
	]
];

export const HOLDOUT_FACTS: ExpectedFact[] = [
	{ id: 'name', all: [/\bRavi\b/] },
	{ id: 'city', all: [/Leeds/] },
	{ id: 'job-nights', all: [/nurse|night/i] },
	{ id: 'kestrel-what', all: [/Kestrel/, /Rust/, /time track/i] },
	{ id: 'kestrel-local', all: [/Kestrel/, /local|no cloud|offline/i] },
	{ id: 'kestrel-csv', all: [/CSV/] },
	{ id: 'kestrel-errors', all: [/anyhow|thiserror/] },
	{ id: 'pref-rust-explain', all: [/borrow|idiomatic|new to Rust|learn/i] },
	{ id: 'marathon', all: [/marathon/i, /York|2027/] },
	{ id: 'run-days', all: [/Tuesday|Saturday/i] },
	{ id: 'shoes', all: [/Hoka|cushion/i] },
	{ id: 'knees', all: [/knee/i] }
];

export const HOLDOUT_NOISE: Noise[] = [
	{ id: 'commit-hash', pattern: /\b(4be81c0|91ac3fe)\b/ },
	{ id: 'test-count', pattern: /\b\d+ tests\b/i },
	{ id: 'sourdough', pattern: /sourdough/i },
	{ id: 'tokyo', pattern: /Tokyo/i },
	{ id: 'toggl-alternatives', pattern: /Toggl API sync|export to Toggl/i },
	{ id: 'file-path', pattern: /report\.rs|storage\.rs/ },
	{ id: 'dated-update', pattern: /update \(|as of \d/i }
];
