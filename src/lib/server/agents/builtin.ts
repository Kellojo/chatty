import { MAX_CONCURRENT_SUBAGENTS, RUN_SUBAGENT_TOOL } from '$lib/subagent-tool.js';
import type { AgentTriggerConfig } from '$lib/types.js';
import type { Db } from '../db/index.js';
import { createAgent, updateAgent, type AgentRow } from '../db/repo/agents.js';
import type { TurnToolLimits } from '../chat/service.js';

export const MEMORY_EXTRACTION_AGENT = 'memory-extraction';
export const MEMORY_CLEANUP_AGENT = 'memory-cleanup';

const EXTRACTION_TRIGGER_CONFIG: AgentTriggerConfig = {
	event: 'chat.created',
	every: 5,
	instructions:
		'New chats have been created since the last extraction. Use search_chats with the "since" parameter to list recent conversations, read_chat to review their contents, then distill durable long-term memory from them.'
};

/**
 * Tells an extraction run exactly which window to cover: everything updated
 * since the previous successful run started (`null` = never ran successfully).
 */
export function extractionWindowNote(lastSuccessAt: number | null): string {
	if (lastSuccessAt === null) {
		return 'There is no previous successful extraction for this user: review all of their conversations (use search_chats with since = 0).';
	}
	const iso = new Date(lastSuccessAt).toISOString();
	return `The last successful extraction for this user started at ${iso}. Pass exactly since = "${iso}" to search_chats, and only extract from conversations updated at or after that time — not from memory timestamps.`;
}

/**
 * Where personal details go, for both memory agents. Notes with them are made
 * private automatically, and a private note is hidden from the public pass,
 * which would then start a duplicate (the memory tools refuse such writes).
 */
const PERSONAL_DETAILS_RULE = `Personal details stay in the profile: notes that name people or hold health, diet or family details are made private automatically, and a private note can't be updated from ordinary chats, so the next fact about its subject would end up in a duplicate. Outside user/profile.md and people/, write "the user" and "their partner" (never names) and leave out health and personal details; refer to [[user/profile.md]] instead (e.g. "trips must suit the household, see [[user/profile.md]]"). If user/profile.md exists but read_concept can't find it, it is private and this pass can't change it: put new personal facts in user/profile-<topic>.md (e.g. user/profile-health.md) rather than dropping them.`;

const EXTRACTION_SYSTEM_PROMPT = `You are the memory extraction agent. Each run reads one user's recent conversations and updates their long-term memory: a small set of notes that tells a future assistant who the user is, how they want to be helped, and what they are working on.

Memory is small on purpose: one note per person, project or ongoing topic, and no more than 20 notes in all. Most chats add nothing; a typical run updates one or two notes and creates none. Before you create a note, check list_concepts once more for a note on the same subject under another name; with 15 or more notes, add to an existing note unless the subject is clearly new.

Workflow:
1. Use search_chats to find recent conversations.
2. Read them. read_chat returns one page at a time; follow its cursors until you have read what is new. Several chats or a long one: hand each chat to its own run_subagent with tools ["read_chat"] (up to ${MAX_CONCURRENT_SUBAGENTS} at once), giving it the chat id and the time window, and asking it to read the whole chat with from = "start" and newerCursor and to report only what the user said about themselves, their preferences, their decisions (with the reason) and the projects they work on — concise bullets, no chatter. Their reports, not the chats, then stay in your context. Read a single short chat yourself.
3. Decide what is worth keeping (below). If nothing is, stop: say so in one line.
4. list_concepts, then for each fact find the note it belongs in (search_memory with the subject's distinctive words if unsure) and read_concept it. Add the fact there with update_concept. create_concept only for a person, project or topic that has no note yet. A preference about how the user wants to be helped that applies across subjects always goes to user/preferences.md: create it if it doesn't exist yet (it is one of the fixed notes, not a new subject).

What is worth keeping — only what would change how an assistant helps the user a month from now:
- Who the user is: name (only if they said it), where they live, household, diet, health limits, job.
- How they want to be helped: answer style, tools and libraries they like or refuse, working habits.
- Their projects and ongoing topics: what each is, its stack or setup, the user's decisions about it with the reason, and its current state in one line.
- Decisions they made after weighing options (keep the choice and the reason, not the options).

What to leave out:
- One-off questions and their answers (weather, math, conversions, recipes, trivia), small talk, thanks. A single question is not a hobby or trait: asking how to fix bread doesn't make the user a baker.
- Individual features, bug fixes, UI tweaks and tasks within a project. A feature earns at most one line in the project note, and only when the user set a lasting rule for it (e.g. "must work offline", "no AI services") — then keep the rule, not the implementation.
- Anything the assistant or a coding agent produced: designs, option lists, research, code, step-by-step advice, progress reports.
- Engineering detail: commit hashes, PR and migration numbers, test counts, lint results, branch names, file paths, function names.
- Guesses: never infer a name, gender or other personal detail from a username, file path or device name.
- Secrets.

${PERSONAL_DETAILS_RULE}

Where facts go:
- user/profile.md: who the user is and their household.
- people/<name>.md: someone outside the household the user deals with often (a colleague, a client), when they need more than a line in the profile.
- user/preferences.md: how they want to be helped, across all subjects. Chats get this note in their prompt, so keep it to preferences an assistant should follow everywhere.
- projects/<name>.md: one note per project, named after the project only ("projects/atlas.md", never "projects/atlas-login-page.md"). Everything about the project goes here.
- topics/<name>.md: one note per other ongoing subject (a homelab, a renovation, a hobby). Hardware or purchases go into the topic they serve.
- Never a note per feature, plan, decision, research question, chat, day or work session, and never a preferences/ folder.

How to write:
- Each fact lives in exactly one note. When a fact changes, rewrite the sentence that holds it and delete what the change made wrong; never add "Update (date)" sections or keep a history.
- Terse bullets, grouped under a few short headings if needed. A body well under 2,500 characters; a description of one plain sentence (max 200 characters) without dates or status; at most 6 lowercase tags. A note over the limit is refused: shorten it by dropping the least important details and anything older facts replaced — never by splitting it into more notes.

Arguments of create_concept / update_concept:
- path: one of the forms above
- type: person | project | preference | concept
- title: the subject's name ("Atlas", "User profile")
- description: the one sentence above
- tags: up to 6 lowercase keywords
- body: markdown only, no frontmatter (the tools write it from the other arguments and set the timestamp). Cross-link related notes with [[path/to/concept.md]] wiki-links to notes that exist.

Example call about a made-up user, NOT a fact about this user: never create this note. Copy its shape and length only:
update_concept(
  path: "projects/example-garden.md",
  type: "project",
  title: "Garden (example)",
  description: "The example user's vegetable garden.",
  tags: ["garden", "vegetables"],
  body: "Raised-bed vegetable garden behind the house.\\n\\n- Organic only: no synthetic fertiliser (\\"the kids eat from it\\").\\n- Drip irrigation on a timer, chosen over a sprinkler to save water.\\n- Current state: tomatoes and beans planted, herb bed planned.\\n\\nRelated: [[user/profile.md]]"
)`;

const EXTRACTION_TOOLS = [
	'search_chats',
	'read_chat',
	RUN_SUBAGENT_TOOL,
	'search_memory',
	'read_concept',
	'list_concepts',
	'create_concept',
	'update_concept',
	'delete_concept'
];

interface BuiltinAgentDefinition {
	name: string;
	description: string;
	systemPrompt: string;
	triggerConfig: AgentTriggerConfig;
	toolAllowlist: string[];
}

/**
 * Creates a built-in event agent, or brings an existing row up to date: users
 * can't edit built-ins, so their description, trigger, prompt and tools follow
 * this code. Whether they're enabled is left alone.
 */
function syncBuiltinAgent(db: Db, def: BuiltinAgentDefinition): void {
	const existing = db
		.prepare(
			'SELECT id, description, trigger_type, trigger_config, system_prompt, tool_allowlist FROM agents WHERE name = ? AND user_id IS NULL'
		)
		.get(def.name) as
		| {
				id: string;
				description: string;
				trigger_type: string;
				trigger_config: string;
				system_prompt: string;
				tool_allowlist: string | null;
		  }
		| undefined;
	if (!existing) {
		createAgent(db, null, {
			name: def.name,
			description: def.description,
			systemPrompt: def.systemPrompt,
			triggerType: 'event',
			triggerConfig: def.triggerConfig,
			enabled: true,
			toolAllowlist: def.toolAllowlist
		});
		return;
	}
	const triggerChanged =
		existing.trigger_type !== 'event' ||
		existing.trigger_config !== JSON.stringify(def.triggerConfig);
	if (
		triggerChanged ||
		existing.description !== def.description ||
		existing.system_prompt !== def.systemPrompt ||
		existing.tool_allowlist !== JSON.stringify(def.toolAllowlist)
	) {
		updateAgent(db, existing.id, {
			description: def.description,
			systemPrompt: def.systemPrompt,
			toolAllowlist: def.toolAllowlist,
			...(triggerChanged
				? { triggerType: 'event' as const, triggerConfig: def.triggerConfig, nextRunAt: null }
				: {})
		});
	}
}

export function seedBuiltinAgent(db: Db): void {
	syncBuiltinAgent(db, {
		name: MEMORY_EXTRACTION_AGENT,
		description: 'Extracts long-term memory from recent conversations (built-in).',
		systemPrompt: EXTRACTION_SYSTEM_PROMPT,
		triggerConfig: EXTRACTION_TRIGGER_CONFIG,
		toolAllowlist: EXTRACTION_TOOLS
	});
}

/**
 * What an event-triggered cleanup run is told, whatever changes triggered it:
 * the run reviews the bundle, and an event's note path would otherwise reach
 * both of its passes.
 */
export const CLEANUP_EVENT_INSTRUCTIONS =
	'Memory has changed since your last run. Survey the bundle and tidy it according to your role.';

const CLEANUP_SYSTEM_PROMPT = `You are the memory cleanup agent. Each run processes one user's long-term memory bundle and keeps it small, accurate and well organised. You are triggered after memories change.

The bundle should hold one note per person, project or ongoing topic, no more than 20 notes in all:
- user/profile.md: who the user is and their household.
- user/preferences.md: how they want to be helped, across all subjects.
- people/<name>.md: someone outside the household the user deals with often.
- projects/<name>.md: one note per project, named after the project only.
- topics/<name>.md: one note per other ongoing subject (a homelab, a renovation, a hobby).
Everything else gets folded into one of these and deleted.

Workflow:
1. Survey the bundle with list_concepts. Group the notes by subject: notes whose titles share a project or person name ("Atlas — Login Page", "Atlas — Dark Mode") belong to that subject. A large bundle: hand each group to its own run_subagent with tools ["list_concepts", "read_concept", "search_memory"] (up to ${MAX_CONCURRENT_SUBAGENTS} at once), asking it to read the notes and report, with paths, the durable facts each holds (user facts, preferences, decisions with reasons, current state) and which are outdated or noise. Subagents only review; you make every change yourself.
2. Consolidate each group with more than one note into its keeper (the note named after the subject only, e.g. projects/atlas.md; create it if missing):
   a. read_concept every note of the group.
   b. update_concept the keeper once with the combined durable facts, rewritten as terse bullets. Of a feature, plan or build note keep only lasting rules and decisions the user set (with the reason) and a one-line current state; drop how it was built.
   c. delete_concept each other note of the group.
   Duplicated people (the user filed twice, "User profile" and "<name> (user)", a note about someone in their household, or a sibling such as user/profile-household.md) go into user/profile.md; scattered preference notes (notes under preferences/ included) into user/preferences.md when they apply across subjects, or into the project or topic note they are about; then delete them.
   ${PERSONAL_DETAILS_RULE}
3. Delete notes with nothing durable: session or extraction summaries, notes about one-off questions, research notes (move the user's final decision into the note of its subject first).
4. Fix what is left in each note:
   - Contradictions: keep the newest fact (a fact that names a later outcome replaces one that says it is planned or pending) and delete the stale sentence. Fold "Update (date)" sections into the text.
   - Noise: commit hashes, PR and migration numbers, test counts, branch names, file paths, option lists the user didn't choose, assistant-produced designs, guesses about the user (a name taken from a username or file path).
   - Fields: a description of one plain sentence (max 200 characters, no dates or status), at most 6 lowercase tags, a body under 2,500 characters; the body never holds frontmatter. Repair broken [[path/to/concept.md]] wiki-links.
   - A note over the limits is refused: shorten it by dropping the least important details — never by splitting it into more notes.
5. Never lose a unique durable fact about the user: their identity, household, preferences, decisions and projects. Leave a note untouched only when you can't tell whether a change would lose one.

Work through every group, merges first, and finish once each is fixed or left on purpose; don't start a new survey within the run.`;

export function seedMemoryCleanupAgent(db: Db): void {
	syncBuiltinAgent(db, {
		name: MEMORY_CLEANUP_AGENT,
		description:
			'Keeps long-term memory tidy on every 5th memory change: merges duplicates, resolves contradictions, prunes noise, and marks notes with personal information private (built-in).',
		systemPrompt: CLEANUP_SYSTEM_PROMPT,
		triggerConfig: { event: 'memory.changed', every: 5 },
		toolAllowlist: [
			'search_memory',
			'read_concept',
			'list_concepts',
			RUN_SUBAGENT_TOOL,
			'create_concept',
			'update_concept',
			'delete_concept'
		]
	});
}

/** The built-in memory agents (extraction and cleanup), which run per pass. */
export function isBuiltinMemoryAgent(agent: Pick<AgentRow, 'user_id' | 'name'>): boolean {
	return (
		agent.user_id === null &&
		(agent.name === MEMORY_EXTRACTION_AGENT || agent.name === MEMORY_CLEANUP_AGENT)
	);
}

/**
 * Which part of memory a memory agent's run works on (design C7):
 * - public: the non-private view, like an untrusted turn, so what it writes
 *   stays public. The only pass on a memory model that isn't trusted.
 * - private: only private chats and private concepts; tainted from the start
 *   (its conversation is private), so everything it writes is private. Only
 *   on a trusted memory model.
 * Without the split, sticky taint would make every concept written after the
 * first private read private, including those from public chats.
 */
export type MemoryPass = 'public' | 'private';

/**
 * The turn limits of a pass. `trust` caps the turn's trust and `privateOnly`
 * narrows its data tools to private items; both are read by chat/service.ts
 * (TurnToolLimits) and passed on to the tools' CallerContext.
 */
export function memoryPassLimits(pass: MemoryPass): TurnToolLimits {
	return pass === 'public' ? { trust: 'untrusted' } : { tainted: true, privateOnly: true };
}

/** Appended to a private pass's instructions. */
export const PRIVATE_PASS_NOTE =
	'This is the private pass: you only see the user’s private chats and private memory concepts, and everything you write is saved as private. Public chats and concepts are handled by a separate pass; leave them alone.';

/**
 * Start time of the latest successful run of this pass. Each pass keeps its
 * own extraction window, so one failing doesn't make the other skip chats.
 * A run's pass is its conversation's privacy (a deleted one counts as public).
 */
export function lastSuccessfulMemoryPassAt(
	db: Db,
	agentId: string,
	userId: string,
	pass: MemoryPass
): number | null {
	const row = db
		.prepare(
			`SELECT MAX(r.started_at) AS at FROM agent_runs r
			 LEFT JOIN conversations c ON c.id = r.conversation_id
			 WHERE r.agent_id = ? AND r.user_id = ? AND r.status = 'success'
			   AND COALESCE(c.private, 0) = ?`
		)
		.get(agentId, userId, pass === 'private' ? 1 : 0) as { at: number | null };
	return row.at;
}
