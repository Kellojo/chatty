import type { ModelMessage } from 'ai';
import { CHANGES_LEAD, PART_LEAD } from './snapshot.js';

// Every browser call answers with the page, so a browsing turn resends each
// earlier page with every step: nine steps on a 4k-token page is 36k tokens of
// pages the model has moved past, whose refs no longer work. Only the latest
// full snapshot (and the change lists after it, which build on it) is kept.

/** Browser tools whose result is a page snapshot or a change list. */
const PAGE_TOOLS = new Set([
	'browser_open',
	'browser_snapshot',
	'browser_click',
	'browser_type',
	'browser_select',
	'browser_press',
	'browser_wait',
	'browser_back',
	'browser_tabs'
]);
/** Smaller results (errors, tab lists, short pages) cost little to keep. */
const MIN_PRUNE_CHARS = 600;
const PRUNED_NOTE =
	'[Older page snapshot removed to save context: a later snapshot replaces it, and its refs may no longer work.]';

type ContentPart = Exclude<ModelMessage['content'], string>[number];
type ToolResultPart = Extract<ContentPart, { type: 'tool-result' }>;

function resultText(output: ToolResultPart['output']): string | null {
	if (output.type === 'text' || output.type === 'error-text') return output.value;
	if (output.type === 'content') {
		return output.value.map((p) => (p.type === 'text' ? p.text : '')).join('\n');
	}
	return null;
}

/** A whole page, as opposed to one element of it or a list of changes. */
function isFullPage(text: string): boolean {
	const body = text.split('\n\n').slice(1).join('\n\n');
	return (
		/^Page: |\nPage: /.test(text) &&
		body.includes('[ref=') &&
		!body.startsWith(CHANGES_LEAD) &&
		!body.startsWith(PART_LEAD)
	);
}

/** The result's lead and page line, so the model still knows where it was. */
function prunedText(text: string): string {
	const head = text.split('\n\n')[0].split('\n').slice(0, 2).join('\n');
	return `${head}\n${PRUNED_NOTE}`;
}

/**
 * Replaces browser page results older than the latest full snapshot with their
 * page line. Returns `messages` itself when nothing changed, and is idempotent,
 * so running it before every step keeps the prompt prefix stable between
 * snapshots (and the prompt cache with it).
 */
export function pruneBrowserSnapshots(messages: ModelMessage[]): ModelMessage[] {
	const results: { message: number; part: number; text: string }[] = [];
	messages.forEach((m, i) => {
		if (m.role !== 'tool') return;
		m.content.forEach((part, p) => {
			if (part.type !== 'tool-result' || !PAGE_TOOLS.has(part.toolName)) return;
			const text = resultText(part.output);
			if (text !== null) results.push({ message: i, part: p, text });
		});
	});
	let latest = -1;
	results.forEach((r, i) => {
		if (isFullPage(r.text)) latest = i;
	});
	if (latest <= 0) return messages;

	let next: ModelMessage[] | null = null;
	for (const r of results.slice(0, latest)) {
		if (r.text.length < MIN_PRUNE_CHARS || r.text.includes(PRUNED_NOTE)) continue;
		next ??= messages.slice();
		const message = next[r.message] as Extract<ModelMessage, { role: 'tool' }>;
		const content = message.content.slice();
		const part = content[r.part] as ToolResultPart;
		content[r.part] = { ...part, output: { type: 'text', value: prunedText(r.text) } };
		next[r.message] = { ...message, content };
	}
	return next ?? messages;
}
