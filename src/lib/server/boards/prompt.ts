// What the model is told about a conversation's canvas: the system-prompt section (PLAN.md §6.3)
// and the per-turn selection the canvas sends with a message (§6.2).
import type { Db } from '../db/index.js';
import { ITEM_TYPES, itemLabel, type BoardItem } from '$lib/boards/items.js';
import type { BoardContext } from '$lib/boards/context.js';
import type { MessageBoardSelection } from '$lib/types.js';
import { getBoardByConversation, getBoardItems } from './repo.js';
import { AGENT_OUTPUT_TITLE } from './projection.js';

const PRESET_LINES: Record<string, string[]> = {
	design: [
		'This canvas is for designing interfaces. Build screens as HTML items; use a 390 px wide viewport for mobile and 1280 px for desktop.',
		'When asked for options, make each variant its own HTML item so they can be compared side by side, and keep earlier versions instead of replacing them with something unrelated.'
	],
	trip: [
		'This canvas is for planning a trip. Use one frame per day, titled with the day and date, and put that day’s stops, times and notes inside it.',
		'Keep practical details (addresses, opening hours, travel times, prices) on the notes themselves so the plan reads on its own.'
	],
	brainstorm: [
		'This canvas is for brainstorming. Prefer many short notes over long ones, group related ideas in titled frames, and use note colours to tell groups apart.'
	]
};

/** When a canvas is worth using; the prompt section, coding turns and tool descriptions share it. */
export const CANVAS_WHEN =
	'Use it for visual work (interface designs, mockups, diagrams, visualizations) or when the user asks for it; answer everything else in the chat as usual.';

/** The system-prompt section for a conversation that has a canvas. */
export function boardPromptSection(preset: string): string {
	const lines = [
		'## Canvas',
		`This conversation has a canvas: a board the user sees next to this chat. ${CANVAS_WHEN} Use the canvas_* tools for it, and whiteboard tools only when the user names their whiteboard app or a whiteboard board.`,
		`Item types: ${ITEM_TYPES.join(', ')}. Frames group items; give an item a parent frame to put it inside.`,
		'- Omit x, y, w and h unless the user asks for an exact spot: the server places items so they never overlap.',
		'- Put variants side by side in one frame, one item per variant.',
		'- For pages, mockups and interactive previews use canvas_set_html with a complete, self-contained HTML document: inline CSS, no external scripts except well-known CDNs, no base64 images. Keep each document under 30 KB; put images on the board as image items instead. Updating an existing HTML item adds a new version, so edit it rather than creating a copy.',
		'- Call canvas_get_board before large edits, or when you are unsure what is on the board, instead of guessing ids.',
		'- Keep chat replies short when the result is on the canvas; say what you changed.'
	];
	const presetLines = PRESET_LINES[preset];
	if (presetLines) lines.push('', ...presetLines);
	return lines.join('\n');
}

/** The selected items that still exist, in the order the canvas sent them. */
export function selectedBoardItems(
	db: Db,
	conversationId: string,
	context: BoardContext | undefined
): BoardItem[] {
	if (!context || context.selected.length === 0) return [];
	const board = getBoardByConversation(db, conversationId);
	if (!board) return [];
	const byId = new Map(getBoardItems(db, board.id, context.selected).map((i) => [i.id, i]));
	return [...new Set(context.selected)].flatMap((id) => byId.get(id) ?? []);
}

function versionNote(item: BoardItem): string {
	return item.html ? `v${item.html.n}` : '';
}

/**
 * The block appended to this turn's user message (prompt copy only):
 * `Canvas selection: page3 (html) "B · Social first", html v3; n7 (note) "Keep it short"`.
 */
export function selectionPromptBlock(items: readonly BoardItem[]): string {
	if (items.length === 0) return '';
	const entries = items.map((item) => {
		const version = versionNote(item);
		return `${item.id} (${item.type}) ${JSON.stringify(itemLabel(item))}${version ? `, html ${version}` : ''}`;
	});
	return `Canvas selection: ${entries.join('; ')}`;
}

/**
 * What every coding turn's text gets. The coding agent reaches the chat's canvas through Chatty's
 * MCP gateway, so it is told the conversation id to pass (the gateway creates the board on first
 * use, so the user needn't open it first), when a canvas is worth it, and the selection by id:
 * `[Canvas selection: p1 "B · Social first" (html, v3), n7 "Keep it short" (note)]`. A chat
 * without a canvas gets a shorter line, so turns that never need one carry little.
 */
export function codingCanvasLines(
	conversationId: string,
	items: readonly BoardItem[],
	exists: boolean
): string {
	const lines = [
		exists
			? `[This chat has a canvas in Chatty: a board next to the chat. ${CANVAS_WHEN} To read or change it, use the canvas_* tools of the Chatty MCP server with conversation_id "${conversationId}": screens and mockups with canvas_set_html, notes, images and frames with canvas_add_items. Pages and images can be files in your workspace, given as path, so their contents stay out of your context. Pages you show with html_render (path or html) also land on it, in the "${AGENT_OUTPUT_TITLE}" frame; rendering a page again under the same title adds a version.]`
			: `[This chat can get a canvas in Chatty: a board next to the chat, created by the first canvas_* call of the Chatty MCP server with conversation_id "${conversationId}". ${CANVAS_WHEN}]`
	];
	if (items.length > 0) {
		const entries = items.map((item) => {
			const version = versionNote(item);
			return `${item.id} ${JSON.stringify(itemLabel(item))} (${item.type}${version ? `, ${version}` : ''})`;
		});
		lines.push(`[Canvas selection: ${entries.join(', ')}]`);
	}
	return lines.join('\n');
}

/** What the user message's metadata keeps, so the transcript can show "with 2 selected". */
export function selectionSummary(items: readonly BoardItem[]): MessageBoardSelection | undefined {
	if (items.length === 0) return undefined;
	return { selected: items.length, labels: items.slice(0, 10).map((i) => itemLabel(i)) };
}
