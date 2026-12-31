/**
 * How tool calls are presented in the chat timeline: a readable label, a
 * one-line detail (the command, path, query…) and a kind that picks the icon.
 * Shared by builtin MCP tools and coding-agent (T3) items.
 */

import { hasImageExtension } from './coding-assets.js';
import { parseSubagentToolResult } from './subagent-tool.js';

export type ToolKind =
	| 'command'
	| 'code'
	| 'edit'
	| 'read'
	| 'search'
	| 'web'
	| 'agent'
	| 'subagent'
	| 'memory'
	| 'skill'
	| 'image'
	| 'audio'
	| 'math'
	| 'time'
	| 'settings'
	| 'weather'
	| 'paperless'
	| 'browser'
	| 'wait'
	| 'chat'
	| 'checkpoint'
	| 'todo'
	| 'question'
	| 'approval'
	| 'error'
	| 'tool';

export interface ToolMeta {
	label: string;
	server: string;
	kind: ToolKind;
	/** Input field shown as the one-line detail. */
	detail?: string;
}

// Tools of the math server before it was merged into calculate/statistics are
// kept so older chats still render with readable labels.
const MATH_TOOLS = [
	['statistics', 'Statistics'],
	['add', 'Add'],
	['subtract', 'Subtract'],
	['multiply', 'Multiply'],
	['divide', 'Divide'],
	['power', 'Power'],
	['sqrt', 'Square root'],
	['abs', 'Absolute value'],
	['round', 'Round'],
	['floor', 'Round down'],
	['ceil', 'Round up'],
	['modulo', 'Modulo'],
	['log', 'Logarithm'],
	['exp', 'Exponential'],
	['factorial', 'Factorial'],
	['gcd', 'Greatest common divisor'],
	['lcm', 'Least common multiple'],
	['min', 'Minimum'],
	['max', 'Maximum'],
	['sum', 'Sum'],
	['mean', 'Mean'],
	['median', 'Median'],
	['stdev', 'Standard deviation'],
	['percentage', 'Percentage'],
	['convert_units', 'Convert units'],
	['convert_many', 'Convert several units'],
	['list_units', 'List units']
] as const;

/** Readable names for the bundled MCP servers; user-added servers keep their own name. */
const SERVER_LABELS: Record<string, string> = {
	webfetch: 'Web',
	websearch: 'Web search',
	datetime: 'Date & time',
	'chat-search': 'Chat search',
	fs: 'Files',
	settings: 'Settings',
	memory: 'Memory',
	agents: 'Agents',
	subagents: 'Subagents',
	coding: 'Coding',
	skills: 'Skills',
	'code-exec': 'Code',
	image: 'Images',
	speech: 'Speech',
	wait: 'Wait',
	math: 'Math',
	weather: 'Weather',
	paperless: 'Paperless',
	browser: 'Browser',
	board: 'Canvas'
};

export function serverLabel(server: string): string {
	return SERVER_LABELS[server] ?? server;
}

export const TOOL_META: Record<string, ToolMeta> = {
	fetch: { label: 'Fetch URL', server: 'webfetch', kind: 'web', detail: 'url' },
	// Also the name coding agents (T3) report their searches under; the label fits both.
	web_search: { label: 'Web search', server: 'websearch', kind: 'web', detail: 'query' },
	search_places: { label: 'Search places', server: 'websearch', kind: 'web', detail: 'query' },
	now: { label: 'Current time', server: 'datetime', kind: 'time' },
	// Removed tools; kept so past chats still label their calls.
	get_timezone: { label: 'Get timezone', server: 'datetime', kind: 'time' },
	format: { label: 'Format date', server: 'datetime', kind: 'time', detail: 'iso' },
	convert: { label: 'Convert timezone', server: 'datetime', kind: 'time', detail: 'to' },
	search_chats: { label: 'Search chats', server: 'chat-search', kind: 'chat', detail: 'query' },
	read_chat: { label: 'Read chat', server: 'chat-search', kind: 'chat' },
	fs_ls: { label: 'List files', server: 'fs', kind: 'read', detail: 'path' },
	fs_read: { label: 'Read file', server: 'fs', kind: 'read', detail: 'path' },
	// fs_head, fs_tail and fs_wc were merged into fs_read; kept for older chats.
	fs_head: { label: 'Read file start', server: 'fs', kind: 'read', detail: 'path' },
	fs_tail: { label: 'Read file end', server: 'fs', kind: 'read', detail: 'path' },
	fs_wc: { label: 'Count words', server: 'fs', kind: 'read', detail: 'path' },
	fs_grep: { label: 'Search in files', server: 'fs', kind: 'search', detail: 'pattern' },
	fs_glob: { label: 'Find files', server: 'fs', kind: 'search', detail: 'pattern' },
	fs_write: { label: 'Write file', server: 'fs', kind: 'edit', detail: 'path' },
	fs_edit: { label: 'Edit file', server: 'fs', kind: 'edit', detail: 'path' },
	fs_mkdir: { label: 'Create directory', server: 'fs', kind: 'edit', detail: 'path' },
	fs_rm: { label: 'Delete file', server: 'fs', kind: 'edit', detail: 'path' },
	fs_curl: { label: 'Download file', server: 'fs', kind: 'web', detail: 'url' },
	// The settings server was removed; kept so past chats still label its calls.
	get_setting: { label: 'Get setting', server: 'settings', kind: 'settings', detail: 'key' },
	list_settings: { label: 'List settings', server: 'settings', kind: 'settings' },
	update_setting: { label: 'Update setting', server: 'settings', kind: 'settings', detail: 'key' },
	search_memory: { label: 'Search memory', server: 'memory', kind: 'memory', detail: 'query' },
	read_concept: { label: 'Read memory', server: 'memory', kind: 'memory', detail: 'path' },
	list_concepts: { label: 'List memories', server: 'memory', kind: 'memory' },
	create_concept: { label: 'Save memory', server: 'memory', kind: 'memory', detail: 'path' },
	update_concept: { label: 'Update memory', server: 'memory', kind: 'memory', detail: 'path' },
	delete_concept: { label: 'Delete memory', server: 'memory', kind: 'memory', detail: 'path' },
	remember_preference: {
		label: 'Remember preference',
		server: 'memory',
		kind: 'memory',
		detail: 'preference'
	},
	list_agents: { label: 'List agents', server: 'agents', kind: 'agent' },
	get_agent: { label: 'Get agent', server: 'agents', kind: 'agent', detail: 'agentId' },
	create_agent: { label: 'Create agent', server: 'agents', kind: 'agent', detail: 'name' },
	update_agent: { label: 'Update agent', server: 'agents', kind: 'agent', detail: 'agentId' },
	delete_agent: { label: 'Delete agent', server: 'agents', kind: 'agent', detail: 'agentId' },
	start_agent: { label: 'Start agent', server: 'agents', kind: 'agent', detail: 'agentId' },
	get_agent_run: { label: 'Check agent run', server: 'agents', kind: 'agent', detail: 'runId' },
	list_coding_projects: { label: 'List coding projects', server: 'coding', kind: 'agent' },
	run_subagent: { label: 'Subagent', server: 'subagents', kind: 'subagent', detail: 'description' },
	propose_coding_task: {
		label: 'Proposed a coding task',
		server: 'coding',
		kind: 'agent',
		detail: 'title'
	},
	load_skill: { label: 'Load skill', server: 'skills', kind: 'skill', detail: 'name' },
	read_skill_reference: {
		label: 'Read skill reference',
		server: 'skills',
		kind: 'skill',
		detail: 'path'
	},
	create_skill: { label: 'Create skill', server: 'skills', kind: 'skill', detail: 'name' },
	update_skill: { label: 'Update skill', server: 'skills', kind: 'skill', detail: 'name' },
	delete_skill: { label: 'Delete skill', server: 'skills', kind: 'skill', detail: 'name' },
	code_exec: { label: 'Run code', server: 'code-exec', kind: 'code', detail: 'code' },
	generate_image: { label: 'Generate image', server: 'image', kind: 'image', detail: 'prompt' },
	edit_image: { label: 'Edit image', server: 'image', kind: 'image', detail: 'prompt' },
	transcribe_audio: { label: 'Transcribe audio', server: 'speech', kind: 'audio' },
	wait: { label: 'Wait', server: 'datetime', kind: 'wait', detail: 'seconds' },
	get_weather: { label: 'Get weather', server: 'weather', kind: 'weather', detail: 'location' },
	paperless_search: {
		label: 'Search Paperless',
		server: 'paperless',
		kind: 'paperless',
		detail: 'query'
	},
	paperless_read: { label: 'Read document', server: 'paperless', kind: 'paperless', detail: 'id' },
	paperless_file: { label: 'Get document', server: 'paperless', kind: 'paperless', detail: 'id' },
	paperless_labels: {
		label: 'List Paperless labels',
		server: 'paperless',
		kind: 'paperless',
		detail: 'kind'
	},
	browser_open: { label: 'Open page', server: 'browser', kind: 'browser', detail: 'url' },
	browser_snapshot: { label: 'Read page', server: 'browser', kind: 'browser', detail: 'ref' },
	browser_find: { label: 'Find on page', server: 'browser', kind: 'browser', detail: 'text' },
	browser_click: { label: 'Click', server: 'browser', kind: 'browser', detail: 'ref' },
	browser_type: { label: 'Type', server: 'browser', kind: 'browser', detail: 'text' },
	browser_select: { label: 'Select option', server: 'browser', kind: 'browser', detail: 'ref' },
	browser_press: { label: 'Press key', server: 'browser', kind: 'browser', detail: 'key' },
	browser_wait: { label: 'Wait for page', server: 'browser', kind: 'browser', detail: 'text' },
	browser_back: { label: 'Go back', server: 'browser', kind: 'browser' },
	browser_tabs: { label: 'Browser tabs', server: 'browser', kind: 'browser', detail: 'action' },
	browser_screenshot: { label: 'Screenshot', server: 'browser', kind: 'browser' },
	browser_close: { label: 'Close browser', server: 'browser', kind: 'browser' },
	calculate: { label: 'Calculate', server: 'math', kind: 'math', detail: 'expression' },
	search_tools: { label: 'Search tools', server: 'tools', kind: 'search', detail: 'query' },
	canvas_get_board: { label: 'Read canvas', server: 'board', kind: 'read', detail: 'frame' },
	canvas_add_items: { label: 'Add to canvas', server: 'board', kind: 'edit' },
	canvas_update_items: { label: 'Update canvas items', server: 'board', kind: 'edit' },
	canvas_set_html: { label: 'Write canvas page', server: 'board', kind: 'edit', detail: 'title' },
	canvas_delete_items: { label: 'Remove from canvas', server: 'board', kind: 'edit' },
	canvas_arrange: { label: 'Arrange canvas', server: 'board', kind: 'edit', detail: 'layout' },
	canvas_screenshot: { label: 'Canvas screenshot', server: 'board', kind: 'read', detail: 'id' },
	...Object.fromEntries(
		MATH_TOOLS.map(([name, label]) => [name, { label, server: 'math', kind: 'math' as const }])
	),

	// Coding-agent items, see src/lib/server/t3/projection.ts.
	run_command: { label: 'Ran command', server: 'coding', kind: 'command', detail: 'command' },
	edit_files: { label: 'Edited', server: 'coding', kind: 'edit' },
	// web_search: shares the builtin's entry at the top.
	file_search: { label: 'Searched files', server: 'coding', kind: 'search', detail: 'pattern' },
	todo_list: { label: 'Updated plan', server: 'coding', kind: 'todo' },
	approval: { label: 'Approval', server: 'coding', kind: 'approval', detail: 'request' },
	question: { label: 'Asked a question', server: 'coding', kind: 'question' },
	secret_request: {
		label: 'Asked for a secret',
		server: 'coding',
		kind: 'approval',
		detail: 'label'
	},
	link_request: {
		label: 'Asked to link a machine',
		server: 'coding',
		kind: 'approval',
		detail: 'label'
	},
	checkpoint: { label: 'Checkpoint', server: 'coding', kind: 'checkpoint' },
	dynamic_tool: { label: 'Used a tool', server: 'coding', kind: 'tool' },
	error: { label: 'Error', server: 'coding', kind: 'error' },
	notice: { label: 'Notice', server: 'coding', kind: 'tool', detail: 'text' },
	// Shown as its own row (CompactionRow); this names it anywhere else. No input field is a detail.
	compaction: { label: 'Compacted context', server: 'coding', kind: 'tool', detail: 'text' },
	subagent: { label: 'Subagent', server: 'coding', kind: 'subagent', detail: 'description' },

	// The coding agent's own tools, reported by name (Claude Code naming).
	Read: { label: 'Read', server: 'coding', kind: 'read', detail: 'file_path' },
	Write: { label: 'Wrote', server: 'coding', kind: 'edit', detail: 'file_path' },
	Edit: { label: 'Edited', server: 'coding', kind: 'edit', detail: 'file_path' },
	MultiEdit: { label: 'Edited', server: 'coding', kind: 'edit', detail: 'file_path' },
	NotebookEdit: {
		label: 'Edited notebook',
		server: 'coding',
		kind: 'edit',
		detail: 'notebook_path'
	},
	Glob: { label: 'Found files', server: 'coding', kind: 'search', detail: 'pattern' },
	Grep: { label: 'Searched', server: 'coding', kind: 'search', detail: 'pattern' },
	Bash: { label: 'Ran command', server: 'coding', kind: 'command', detail: 'command' },
	PowerShell: { label: 'Ran command', server: 'coding', kind: 'command', detail: 'command' },
	WebFetch: { label: 'Fetched', server: 'coding', kind: 'web', detail: 'url' },
	WebSearch: { label: 'Searched the web', server: 'coding', kind: 'web', detail: 'query' },
	TodoWrite: { label: 'Updated plan', server: 'coding', kind: 'todo' },
	Agent: { label: 'Subagent', server: 'coding', kind: 'subagent', detail: 'description' },
	Task: { label: 'Subagent', server: 'coding', kind: 'subagent', detail: 'description' },
	Skill: { label: 'Used skill', server: 'coding', kind: 'skill', detail: 'skill' },
	ToolSearch: { label: 'Loaded tools', server: 'coding', kind: 'tool', detail: 'query' },
	AskUserQuestion: { label: 'Asked a question', server: 'coding', kind: 'question' },
	ExitPlanMode: { label: 'Proposed a plan', server: 'coding', kind: 'todo' }
};

export interface ToolDisplay {
	label: string;
	detail: string | null;
	kind: ToolKind;
	/** Builtin server name, null for unknown (user-added or coding-agent) tools. */
	server: string | null;
	/** The detail is a sentence (a title, a prompt), not code, a path or arguments. */
	prose: boolean;
}

/**
 * Coding agents sometimes report a step title ("Preparing workspace") where a
 * command would go: a capitalised phrase of plain words, no shell syntax.
 */
function isTitle(text: string | null): boolean {
	return text !== null && /^[A-Z][a-z]+(?: [a-z]+){0,5}$/.test(text);
}

/** Coding-agent kinds whose detail is written for people rather than a machine. */
const PROSE_KINDS = new Set<ToolKind>(['approval', 'question', 'todo', 'subagent']);

/** Input fields holding a file path, shortened to their last segments. */
const PATH_FIELDS = new Set(['path', 'file_path', 'notebook_path']);

/** "mcp__t3-code__preview_open" → server "t3-code", tool "preview_open". */
const MCP_NAME = /^mcp__(.+?)__(.+)$/;

function oneLine(value: unknown): string | null {
	if (value == null) return null;
	const text = typeof value === 'string' ? value : JSON.stringify(value);
	const line = text.replace(/\s+/g, ' ').trim();
	return line ? line : null;
}

function argValue(value: unknown): string {
	if (typeof value === 'string') return value;
	if (Array.isArray(value) && value.every((v) => v === null || typeof v !== 'object')) {
		return value.join(', ');
	}
	return JSON.stringify(value);
}

/** "a: 2 · b: 3" for small argument objects; null when it wouldn't fit on a line. */
function compactArgs(args: Record<string, unknown>): string | null {
	const entries = Object.entries(args).filter(([key]) => key !== 'kind');
	if (entries.length === 0) return null;
	const text = entries.map(([key, value]) => `${key}: ${argValue(value)}`).join(' · ');
	return text.length <= 80 ? text : null;
}

/** The image file a step opened to look at it (`Read` of a screenshot), if it did. */
export function viewedImagePath(name: string, input: unknown): string | null {
	if (TOOL_META[name]?.kind !== 'read' && name !== 'view_image') return null;
	const args = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
	const path = args.file_path ?? args.path;
	return typeof path === 'string' && hasImageExtension(path) ? path : null;
}

/** One step in a few words: "Edited helm.gd", "pnpm test", "Searched: sweep_angle". */
export function stepText(name: string, input: unknown): string {
	const { label, detail, kind } = describeTool(name, input);
	if (!detail) return label;
	if (kind === 'command') return detail;
	const isPath = PATH_FIELDS.has(TOOL_META[name]?.detail ?? '') || name === 'edit_files';
	return isPath ? `${label} ${basename(detail)}` : `${label}: ${detail}`;
}

/** "list_recipes" → "List recipes" for tools from user-added MCP servers. */
function humanize(name: string): string {
	const words = name.replace(/[_-]+/g, ' ').trim();
	return /^[a-z0-9 ]+$/.test(words) ? words.charAt(0).toUpperCase() + words.slice(1) : name;
}

export function basename(path: string): string {
	const parts = path.split(/[\\/]/).filter(Boolean);
	return parts[parts.length - 1] ?? path;
}

/** Shortens absolute paths to the last two segments so details stay scannable. */
function shortPath(path: string): string {
	const parts = path.split(/[\\/]/).filter(Boolean);
	return parts.length > 2 ? `…/${parts.slice(-2).join('/')}` : parts.join('/');
}

function fileList(files: unknown): string | null {
	if (!Array.isArray(files) || files.length === 0) return null;
	const names = files.map((f) => basename(String(f)));
	return names.length > 3
		? `${names.slice(0, 3).join(', ')} +${names.length - 3}`
		: names.join(', ');
}

/** Setup in front of the command itself: `cd <dir> &&`, `S=/some/path;`, or on lines of its own. */
const LEADING_SETUP =
	/^(?:(?:cd\s+|(?:export\s+)?[A-Za-z_]\w*=)(?:"[^"]*"|'[^']*'|[^\s;&"'$(]+)[^\S\n]*(?:;|&&|\n)\s*)+/;

// Coding agents (T3) report tools they don't classify as a free-form title,
// e.g. "Read C:/repo/file.ts" or "Round 1 sidebar review".
const TITLE_VERBS: [RegExp, string, ToolKind][] = [
	[/^read\s+(.+)$/i, 'Read', 'read'],
	[/^(?:write|create)\s+(.+)$/i, 'Wrote', 'edit'],
	[/^(?:grep|search)\s+(.+)$/i, 'Searched', 'search'],
	[/^(?:glob|find)\s+(.+)$/i, 'Found files', 'search'],
	[/^(?:fetch|webfetch)\s+(.+)$/i, 'Fetched', 'web']
];

export function describeTool(name: string, input: unknown): ToolDisplay {
	const args = input && typeof input === 'object' ? (input as Record<string, unknown>) : {};
	const meta = TOOL_META[name];
	if (meta) {
		const builtin = meta.server === 'coding' ? null : meta.server;
		if (name === 'edit_files' || name === 'checkpoint') {
			return {
				label: meta.label,
				detail: fileList(args.files),
				kind: meta.kind,
				server: null,
				prose: false
			};
		}
		let detail = meta.detail ? oneLine(args[meta.detail]) : compactArgs(args);
		if (name === 'question' || name === 'AskUserQuestion') detail = firstQuestion(args.questions);
		if (detail && meta.detail && PATH_FIELDS.has(meta.detail)) detail = shortPath(detail);
		if (name === 'TodoWrite') detail = todoSummary(args.todos);
		// Agents prefix most commands with `cd <repo> &&` and the like; it rarely matters.
		const command = meta.kind === 'command' && meta.detail ? args[meta.detail] : null;
		if (typeof command === 'string') {
			detail = oneLine(command.trim().replace(LEADING_SETUP, '')) ?? detail;
		}
		// A step title stored as a command ("Preparing workspace") reads best as the label itself.
		if (meta.kind === 'command' && isTitle(detail)) {
			return { label: detail!, detail: null, kind: meta.kind, server: null, prose: true };
		}
		const prose = PROSE_KINDS.has(meta.kind) || name === 'notice';
		// Prompts quote commands in markdown backticks; plain text reads better in a row.
		if (detail && prose) detail = detail.replace(/`/g, '');
		return { label: meta.label, detail, kind: meta.kind, server: builtin, prose };
	}
	if (args.kind === 'subagent') {
		return { label: 'Subagent', detail: name, kind: 'subagent', server: null, prose: true };
	}
	const mcp = MCP_NAME.exec(name);
	if (mcp) {
		// Chatty's canvas tools reached through its MCP gateway read like the builtins.
		if (TOOL_META[mcp[2]]?.server === 'board') return describeTool(mcp[2], input);
		// MCP tools from the coding agent's servers: name the tool, show its arguments.
		return {
			label: humanize(mcp[2]),
			detail: compactArgs(args) ?? mcp[1],
			kind: 'tool',
			server: null,
			prose: false
		};
	}
	for (const [pattern, label, kind] of TITLE_VERBS) {
		const match = pattern.exec(name);
		if (match) {
			return { label, detail: shortPath(match[1].trim()), kind, server: null, prose: false };
		}
	}
	const generic = args.kind === 'dynamic_tool' || args.kind === 'checkpoint';
	return {
		label: humanize(name),
		detail: compactArgs(args),
		kind: 'tool',
		server: null,
		// Coding agents report unclassified steps by title only ("Round 1 review").
		prose: generic
	};
}

/**
 * True when the row's detail already shows the whole input (e.g. a short command
 * or a single query), so an expanded view doesn't need to repeat it.
 */
export function detailCoversInput(input: unknown, detail: string | null): boolean {
	if (!detail || detail.length > 80 || !input || typeof input !== 'object') return false;
	const args = input as Record<string, unknown>;
	const values = Object.entries(args).filter(([key]) => key !== 'kind');
	if (values.length === 1 && oneLine(values[0][1]) === detail) return true;
	return compactArgs(args) === detail;
}

/** "3 of 5 done" for a TodoWrite list. */
function todoSummary(todos: unknown): string | null {
	if (!Array.isArray(todos) || todos.length === 0) return null;
	const done = todos.filter((t) => (t as { status?: unknown })?.status === 'completed').length;
	return `${done} of ${todos.length} done`;
}

function firstQuestion(questions: unknown): string | null {
	if (!Array.isArray(questions)) return null;
	const first = questions[0] as { question?: unknown; header?: unknown } | undefined;
	return oneLine(first?.question ?? first?.header ?? null);
}

export interface ToolOutcome {
	label: string;
	negative: boolean;
	/** What the user answered or noted, when known. */
	answer?: string;
}

/** How an approval request or question was resolved, from its recorded decision. */
export function toolOutcome(name: string, output: unknown): ToolOutcome | null {
	if (name === 'secret_request' || name === 'link_request') return cardOutcome(output);
	if (name !== 'approval' && name !== 'question') return null;
	const result = output as
		{ decision?: unknown; status?: unknown; answer?: unknown } | null | undefined;
	const value = result?.decision ?? result?.status;
	if (typeof value !== 'string' || !value) return null;
	const answer =
		typeof result?.answer === 'string' && result.answer.trim() ? result.answer.trim() : undefined;
	const outcome = (label: string, negative: boolean): ToolOutcome =>
		answer ? { label, negative, answer } : { label, negative };
	if (/^accept/i.test(value)) return outcome('Approved', false);
	if (/^(decline|deny|reject)/i.test(value)) return outcome('Declined', true);
	if (/^cancel/i.test(value)) return outcome('Cancelled', true);
	if (name === 'question') return outcome('Answered', false);
	return outcome(value.charAt(0).toUpperCase() + value.slice(1), false);
}

/** Outcomes of a coding agent's secret or link card (T3's `secretStatus` / `linkStatus`). */
const CARD_OUTCOMES: Record<string, ToolOutcome> = {
	saved: { label: 'Saved', negative: false },
	linked: { label: 'Linked', negative: false },
	declined: { label: 'Declined', negative: true },
	cancelled: { label: 'Cancelled', negative: true },
	failed: { label: 'Failed', negative: true }
};

function cardOutcome(output: unknown): ToolOutcome | null {
	const result = output as { status?: unknown; linked?: unknown; failure?: unknown } | null;
	const outcome = typeof result?.status === 'string' ? CARD_OUTCOMES[result.status] : undefined;
	if (!outcome) return null;
	// What was linked, or why linking failed (never a secret: T3 doesn't send it).
	const note = result?.status === 'failed' ? result.failure : result?.linked;
	return typeof note === 'string' && note.trim() ? { ...outcome, answer: note.trim() } : outcome;
}

interface ToolPartLike {
	state: string;
	output?: unknown;
}

/** True when the call failed, including MCP results flagged `isError` and non-zero exit codes. */
export function toolFailed(part: ToolPartLike): boolean {
	if (part.state === 'output-error') return true;
	if (part.state !== 'output-available' || !part.output || typeof part.output !== 'object') {
		return false;
	}
	const output = part.output as { isError?: unknown; exitCode?: unknown };
	if (output.isError === true) return true;
	return typeof output.exitCode === 'number' && output.exitCode !== 0;
}

/**
 * Whether a call still runs: no result yet, or only a preliminary one (a code_exec
 * script reporting the tool calls it makes), and only while its reply is streaming.
 */
export function isToolRunning(
	part: { state: string; preliminary?: boolean },
	active: boolean
): boolean {
	return active && isToolPending(part);
}

/** Started but without a final result: running, or interrupted once its reply ended. */
export function isToolPending(part: { state: string; preliminary?: boolean }): boolean {
	return (
		part.state === 'input-streaming' ||
		part.state === 'input-available' ||
		part.preliminary === true
	);
}

export type SubagentPhase = 'running' | 'done' | 'failed' | 'stopped';

function firstLine(text: unknown): string | null {
	if (typeof text !== 'string') return null;
	let heading: string | null = null;
	for (const raw of text.split('\n')) {
		// Drop markdown markers so a "- item" line reads as plain text.
		const line = raw
			.replace(/^[#>*\-\s]+/, '')
			.replace(/\*\*/g, '')
			.trim();
		if (!line) continue;
		// A heading ("## Findings") says less than the line under it.
		if (/^\s*#/.test(raw)) {
			heading ??= line;
			continue;
		}
		return line;
	}
	return heading;
}

// Claude Code subagents hand their report straight to the parent agent, which
// leaves only this notice as the tool result.
const HANDBACK_NOTICE = /report was delivered to you as a message/i;

/**
 * The second line under a subagent: what it's doing while it runs, and what it
 * came back with once it's done.
 */
export function subagentActivity(
	input: unknown,
	output: unknown,
	phase: SubagentPhase
): string | null {
	const args = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
	const task = firstLine(args.prompt);
	if (phase === 'running') return firstLine(args.progress) ?? task;
	if (phase === 'stopped') return firstLine(args.progress) ?? task;
	// Chatty's own subagents (run_subagent) return their report as JSON.
	const own = parseSubagentToolResult(output);
	if (own) return firstLine(phase === 'failed' ? own.error : own.result) ?? task;
	if (phase === 'failed') return firstLine(output) ?? task;
	const result = typeof output === 'string' ? output : null;
	if (result && HANDBACK_NOTICE.test(result)) return 'Reported back to the main agent';
	return firstLine(result) ?? firstLine(args.subagent_type) ?? task;
}
