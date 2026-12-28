// What Chatty adds to the text of a coding turn: only what depends on the chat. How to use
// Chatty's tools in general is in the MCP gateway's instructions (../mcp/gatewayInstructions.ts),
// which the agent gets once per session.
import { itemLabel, type BoardItem } from '$lib/boards/items.js';
import { versionNote } from '../boards/prompt.js';

export interface CodingTurnContext {
	conversationId: string;
	/** The message that launches the thread. */
	first: boolean;
	/** Whether the chat has a canvas already (the first canvas_* call creates one). */
	hasCanvas: boolean;
	/** The canvas items selected when the message was sent. */
	selected?: readonly BoardItem[];
}

/**
 * The lines sent after the user's text. The conversation id goes with every turn, since the canvas
 * tools need it and a compacted session may have lost it; the reminder to prefer Chatty's tools
 * only with the first.
 */
export function codingTurnContext({
	conversationId,
	first,
	hasCanvas,
	selected = []
}: CodingTurnContext): string {
	const chat = [`Sent from Chatty, conversation_id "${conversationId}".`];
	if (first) {
		chat.push(
			"If you have the Chatty MCP server's tools, prefer them to built-in ones that do the same job (skills, web search, memory, visual work on the canvas); your own file, shell and web fetch tools are fine."
		);
	}
	if (hasCanvas) {
		chat.push(
			'This chat has a canvas, a board next to it: use the canvas_* tools for visual work or when asked. Pages you show with html_render also land on it.'
		);
	}
	const lines = [`[${chat.join(' ')}]`];
	if (selected.length > 0) {
		const entries = selected.map((item) => {
			const version = versionNote(item);
			return `${item.id} ${JSON.stringify(itemLabel(item))} (${item.type}${version ? `, ${version}` : ''})`;
		});
		lines.push(`[Canvas selection: ${entries.join(', ')}]`);
	}
	return lines.join('\n');
}
