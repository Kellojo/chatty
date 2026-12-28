// What the MCP gateway tells a client about itself when it connects. Clients put this in the
// model's context once per session (it also survives compaction), so it carries everything that
// doesn't depend on a chat: which of the client's own tools Chatty's replace, and the user's
// skills, which no gateway tool lists. What does depend on a chat goes with each coding turn
// (see ../t3/turn-context.ts).

import type { Db } from '../db/index.js';
import type { ResolvedMcpAccess } from '../db/repo/mcp-gateway.js';
import { listAllSkills } from '../skills/scanner.js';
import { canSearch } from '../websearch/service.js';

/** Claude Code cuts server instructions at 2048 characters. */
export const MAX_INSTRUCTIONS = 2000;
/** Longest skill description listed. */
const MAX_SKILL_DESCRIPTION = 140;

// Codex wants the first 512 characters to stand on their own, so the general rule comes first.
const INTRO =
	"Tools from Chatty, the user's self-hosted AI chat app. They act as the user. " +
	'When one of them does the same job as a tool built into your app, use the Chatty one. ' +
	'Exceptions: keep using your own file, shell, code and web fetch tools.';

/** Builtin tools worth preferring; each line is only sent when the key may call `tool`. */
const GUIDANCE: { server: string; tool: string; line: string }[] = [
	{
		server: 'websearch',
		tool: 'web_search',
		line: '- Web search: web_search. Read results with your own web fetch.'
	},
	{
		server: 'memory',
		tool: 'search_memory',
		line: "- Memory about the user: search_memory when their preferences, people or background matter. Notes about a repository stay in your own memory or the repository's files."
	},
	{
		server: 'memory',
		tool: 'remember_preference',
		line: '- Lasting preferences the user states about themselves: remember_preference.'
	},
	{
		server: 'chat-search',
		tool: 'search_chats',
		line: '- Earlier conversations: search_chats.'
	},
	{
		server: 'agents',
		tool: 'create_agent',
		line: "- Reminders and scheduled or recurring work: create_agent, not your app's own scheduler."
	},
	{
		server: 'board',
		tool: 'canvas_set_html',
		line: '- Mockups, diagrams and visualizations: the canvas_* tools, instead of artifacts or previews. Only when a message gives you a Chatty conversation_id to pass.'
	}
];

function clip(text: string, max: number): string {
	const line = text.replace(/\s+/g, ' ').trim();
	return line.length <= max ? line : `${line.slice(0, max - 1).trimEnd()}…`;
}

/** The skills list, with descriptions for as many as fit in `room` and names for the rest. */
function skillLines(skills: { name: string; description: string }[], room: number): string {
	const head =
		"- Skills: the user's instruction packs. When a task matches one, call load_skill with its name first, and prefer it to a similar skill of your own:";
	const names = (from: number) =>
		from < skills.length
			? `\n  - Also: ${skills
					.slice(from)
					.map((s) => s.name)
					.join(', ')}`
			: '';
	const described = skills.map(
		(s) => `\n  - ${s.name}: ${clip(s.description, MAX_SKILL_DESCRIPTION)}`
	);
	for (let count = skills.length; count > 0; count--) {
		const text = head + described.slice(0, count).join('') + names(count);
		if (text.length <= room) return text;
	}
	return clip(head + names(0), room);
}

/** The instructions for a key with this access, never longer than MAX_INSTRUCTIONS. */
export async function gatewayInstructions(
	db: Db,
	userId: string,
	access: ResolvedMcpAccess
): Promise<string> {
	const builtin = new Set(access.servers.filter((s) => s.builtin === 1).map((s) => s.name));
	const allows = (server: string, tool: string) => {
		if (!builtin.has(server)) return false;
		const tools = access.tools.get(server);
		return !tools || tools.has(tool);
	};
	const lines = [
		INTRO,
		...GUIDANCE.filter(
			(g) => allows(g.server, g.tool) && (g.tool !== 'web_search' || canSearch(db, 'web'))
		).map((g) => g.line)
	];
	if (allows('skills', 'load_skill')) {
		const skills = (await listAllSkills(userId)).filter((s) => s.enabled);
		const room = MAX_INSTRUCTIONS - lines.join('\n').length - 1;
		if (skills.length > 0) lines.push(skillLines(skills, room));
	}
	return lines.join('\n');
}
