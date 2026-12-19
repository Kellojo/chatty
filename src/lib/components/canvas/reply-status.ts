// What the reply card over the canvas composer shows for the latest reply: the step the agent is
// on while it works, and its newest words (the latest update while streaming, the closing summary
// once done), not the whole reply squeezed into two lines.
import { describeTool } from '$lib/tool-meta.js';

interface PartLike {
	type: string;
	text?: string;
	toolName?: string;
	state?: string;
	input?: unknown;
}

export interface ReplyStatus {
	/** The step in progress ("Write canvas page · Today - mobile"); null when none is running. */
	activity: string | null;
	/** The words to show: the newest paragraph while streaming, the last text block when done. */
	text: string;
}

const DONE_STATES = new Set(['output-available', 'output-error', 'output-denied']);

function toolName(part: PartLike): string | null {
	if (part.type === 'dynamic-tool') return part.toolName ?? null;
	if (part.type.startsWith('tool-')) return part.type.slice(5);
	return null;
}

function lastParagraph(text: string): string {
	const paragraphs = text
		.split(/\n\s*\n/)
		.map((p) => p.trim())
		.filter(Boolean);
	return paragraphs[paragraphs.length - 1] ?? '';
}

export function replyStatus(parts: readonly PartLike[], streaming: boolean): ReplyStatus {
	const texts = parts.filter((p) => p.type === 'text' && p.text?.trim());
	const lastText = texts[texts.length - 1]?.text?.trim() ?? '';
	let activity: string | null = null;
	if (streaming) {
		const last = parts[parts.length - 1];
		const name = last ? toolName(last) : null;
		if (last && name && !DONE_STATES.has(last.state ?? '')) {
			const shown = describeTool(name, last.input);
			activity = shown.detail ? `${shown.label} · ${shown.detail}` : shown.label;
		}
	}
	return { activity, text: streaming ? lastParagraph(lastText) : lastText };
}
