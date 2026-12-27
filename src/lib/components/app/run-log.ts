// Folding a run's running commentary: agents write a short note between nearly
// every pair of steps, which buries the answer. The notes and steps before a
// reply's last text become one log row; anything longer stays a normal message.

import { messageText } from '$lib/chat-history.js';
import {
	groupParts,
	isToolPart,
	reasoningTiming,
	type IndexedPart,
	type PartLike,
	type TimelineBlock
} from './timeline.js';

/** Longer texts are findings or plans to read, not notes. */
const NOTE_MAX_CHARS = 500;
/** Lists, headings, quotes, tables, code blocks and images: content, not commentary. */
const STRUCTURED = /^\s*(?:[-*+] |\d+[.)] |#{1,6} |>|\||```|~~~)|!\[/m;

export type RunBlock<P extends PartLike = PartLike> =
	TimelineBlock<P> | { type: 'log'; key: string; items: IndexedPart<P>[] };

export interface LogEntry<P extends PartLike = PartLike> {
	key: string;
	/** What the agent wrote before these steps; null for steps it said nothing about. */
	note: string | null;
	steps: IndexedPart<P>[];
}

const textOf = (part: PartLike) => ((part as { text?: string }).text ?? '').trim();

function isNote(part: PartLike): boolean {
	if (part.type !== 'text') return false;
	const text = textOf(part);
	return text.length <= NOTE_MAX_CHARS && !STRUCTURED.test(text);
}

/** Parts that show nothing, so they don't interrupt a run. */
function isBookkeeping(part: PartLike): boolean {
	return part.type === 'step-start' || part.type.startsWith('source-');
}

/**
 * A reply's blocks with its commentary folded away. The last text always stays:
 * it's the answer or, while the reply is written, the newest note. A stretch
 * without notes, or with notes but no steps, is left as it is.
 */
export function foldNotes<P extends PartLike>(parts: P[]): RunBlock<P>[] {
	const blocks = groupParts(parts);
	const last = blocks.findLastIndex(
		(b) => b.type === 'content' && b.item.part.type === 'text' && textOf(b.item.part) !== ''
	);
	const out: RunBlock<P>[] = [];
	let run: TimelineBlock<P>[] = [];

	const flush = () => {
		const items = run.flatMap((b) => (b.type === 'activity' ? b.items : [b.item]));
		const notes = items.some(({ part }) => part.type === 'text' && textOf(part) !== '');
		if (notes && items.some(({ part }) => isToolPart(part))) {
			out.push({
				type: 'log',
				key: `l${items[0].index}`,
				items: items.filter(({ part }) => !isBookkeeping(part))
			});
		} else {
			out.push(...run);
		}
		run = [];
	};

	blocks.forEach((block, i) => {
		const foldable =
			i < last &&
			(block.type === 'activity' || isNote(block.item.part) || isBookkeeping(block.item.part));
		if (foldable) {
			run.push(block);
		} else {
			flush();
			out.push(block);
		}
	});
	flush();
	return out;
}

/** A log's notes, each with the steps that followed it. */
export function logEntries<P extends PartLike>(items: IndexedPart<P>[]): LogEntry<P>[] {
	const entries: LogEntry<P>[] = [];
	for (const item of items) {
		if (item.part.type === 'text') {
			const note = textOf(item.part);
			if (note) entries.push({ key: `n${item.index}`, note, steps: [] });
		} else {
			if (entries.length === 0) entries.push({ key: `n${item.index}`, note: null, steps: [] });
			entries[entries.length - 1].steps.push(item);
		}
	}
	// Thinking before the first note belongs to it, rather than to a row of its own.
	const [first, second] = entries;
	if (first && second && first.note === null && !first.steps.some((s) => isToolPart(s.part))) {
		second.steps.unshift(...first.steps);
		entries.shift();
	}
	return entries;
}

/** When the run's thinking began and last ended, where its source recorded it. */
export function logTiming(items: IndexedPart[]): {
	startedAt: number | null;
	durationMs: number | null;
} {
	const times = items
		.filter(({ part }) => part.type === 'reasoning')
		.map(({ part }) => reasoningTiming(part));
	const startedAt = times.find((t) => t.startedAt !== null)?.startedAt ?? null;
	const endedAt = times.findLast((t) => t.completedAt !== null)?.completedAt ?? null;
	const known = times.length > 1 && startedAt !== null && endedAt !== null && endedAt > startedAt;
	return { startedAt, durationMs: known ? endedAt - startedAt : null };
}

/** What to copy, share or read aloud: a reply without its folded commentary. */
export function replyText(message: { role?: string; parts: readonly PartLike[] }): string {
	if (message.role !== 'assistant') return messageText(message as never);
	return foldNotes([...message.parts])
		.flatMap((b) => (b.type === 'content' && b.item.part.type === 'text' ? [b.item.part] : []))
		.map(textOf)
		.filter(Boolean)
		.join('\n\n');
}
