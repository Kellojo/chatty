import { CODE_EXEC_TOOL, readNestedToolCalls } from '$lib/code-exec-tool.js';
import { isAskUserPart } from '$lib/ask-user.js';
import { CODING_TASK_NOTICE_PART, isCodingTaskProposalPart } from '$lib/coding-task-proposal.js';
import { readHtmlRender } from '$lib/html-render.js';
import { PRIVACY_NOTICE_PART } from '$lib/private-data.js';
import { describeTool, toolFailed, type ToolKind } from '$lib/tool-meta.js';
import { readCheckpoint } from '$lib/coding-checkpoint.js';
import { isCompactionPart } from '$lib/coding-compaction.js';

/** Minimal shape of a UIMessage part, enough to group and summarise it. */
export interface PartLike {
	type: string;
	toolName?: string;
	input?: unknown;
	output?: unknown;
	state?: string;
}

export interface IndexedPart<P extends PartLike = PartLike> {
	part: P;
	/** Position in `message.parts`, stable across streaming updates. */
	index: number;
}

/**
 * A message rendered as blocks: content (text, files) shown as-is, and runs of
 * consecutive tool calls and reasoning folded into one activity block.
 */
export type TimelineBlock<P extends PartLike = PartLike> =
	| { type: 'content'; key: string; item: IndexedPart<P> }
	| { type: 'activity'; key: string; items: IndexedPart<P>[] };

export function isToolPart(part: PartLike): boolean {
	return part.type === 'dynamic-tool' || part.type.startsWith('tool-');
}

function isActivity(part: PartLike): boolean {
	// A published HTML page is shown inline, like text, rather than folded away.
	if (readHtmlRender(part)) return false;
	// So is an agent's question for the user (answered in the composer's panel).
	if (isAskUserPart(part)) return false;
	// And a proposed coding task, which waits on the user to start it.
	if (isCodingTaskProposalPart(part)) return false;
	// And a coding agent's checkpoint with changed files, shown as a card to open them from.
	if (readCheckpoint(part)) return false;
	// And a coding agent compacting its context, which explains a long quiet spell.
	if (isCompactionPart(part)) return false;
	return part.type === 'reasoning' || isToolPart(part);
}

export function toolName(part: PartLike): string {
	return part.type === 'dynamic-tool' ? (part.toolName ?? 'tool') : part.type.slice(5);
}

/**
 * Whether any part renders something: non-empty text or reasoning, a tool call
 * (HTML pages included) or a file. Bookkeeping parts (`step-start`, sources,
 * data) and not-yet-streamed empty text don't count.
 */
export function hasVisibleContent(parts: PartLike[]): boolean {
	return parts.some((part) => {
		if (part.type === 'text' || part.type === 'reasoning') {
			return ((part as { text?: string }).text ?? '').trim() !== '';
		}
		return (
			part.type === 'file' ||
			part.type === CODING_TASK_NOTICE_PART ||
			part.type === PRIVACY_NOTICE_PART ||
			isToolPart(part)
		);
	});
}

/** Parts that show nothing, so they don't interrupt a run (Chatty's own replies mark every step). */
function isBookkeeping(part: PartLike): boolean {
	return part.type === 'step-start' || part.type.startsWith('source-');
}

export function groupParts<P extends PartLike>(parts: P[]): TimelineBlock<P>[] {
	const blocks: TimelineBlock<P>[] = [];
	parts.forEach((part, index) => {
		if (isBookkeeping(part)) return;
		const item = { part, index };
		const last = blocks[blocks.length - 1];
		if (!isActivity(part)) {
			blocks.push({ type: 'content', key: `c${index}`, item });
		} else if (last?.type === 'activity') {
			last.items.push(item);
		} else {
			blocks.push({ type: 'activity', key: `a${index}`, items: [item] });
		}
	});
	return blocks;
}

/** Few enough steps to read better as plain rows than behind a summary. */
export function isShortRun(items: IndexedPart[]): boolean {
	return items.length <= 3 && items.filter(({ part }) => part.type !== 'reasoning').length <= 2;
}

const PHRASES: Partial<Record<ToolKind, [string, string]>> = {
	command: ['ran a command', 'ran {n} commands'],
	code: ['ran code', 'ran code {n} times'],
	edit: ['edited a file', 'edited {n} files'],
	read: ['read a file', 'read {n} files'],
	search: ['searched once', 'searched {n} times'],
	web: ['fetched a page', 'fetched {n} pages'],
	paperless: ['used Paperless', 'used Paperless {n} times'],
	browser: ['used the browser', 'used the browser {n} times'],
	subagent: ['ran a subagent', 'ran {n} subagents'],
	memory: ['used memory', 'used memory {n} times'],
	math: ['did a calculation', 'did {n} calculations']
};

const ORDER = [
	'edit',
	'command',
	'code',
	'subagent',
	'read',
	'search',
	'web',
	'paperless',
	'browser',
	'memory',
	'math'
];

function priority(kind: string): number {
	const i = ORDER.indexOf(kind);
	return i === -1 ? ORDER.length : i;
}

function parseInput(input: string | undefined): unknown {
	if (!input) return undefined;
	try {
		return JSON.parse(input);
	} catch {
		return undefined;
	}
}

export interface ActivitySummary {
	/** e.g. "Ran 12 commands, read 4 files, edited 3 files" */
	title: string;
	steps: number;
	failed: number;
}

export function summarizeActivity(items: IndexedPart[]): ActivitySummary {
	const counts = new Map<string, number>();
	let steps = 0;
	let failed = 0;
	let thoughts = 0;
	for (const { part } of items) {
		if (part.type === 'reasoning') {
			thoughts += 1;
			continue;
		}
		steps += 1;
		if (toolFailed(part as { state: string })) failed += 1;
		const name = toolName(part);
		const { kind } = describeTool(name, part.input);
		let n = 1;
		if (name === 'edit_files') {
			const files = (part.input as { files?: unknown } | undefined)?.files;
			n = Array.isArray(files) ? Math.max(files.length, 1) : 1;
		}
		const key = PHRASES[kind] ? kind : 'tool';
		counts.set(key, (counts.get(key) ?? 0) + n);
		// The tools a code_exec script called count as the work they are.
		if (name === CODE_EXEC_TOOL) {
			for (const call of readNestedToolCalls((part as { output?: unknown }).output)) {
				const nested = describeTool(call.tool, parseInput(call.input)).kind;
				const nestedKey = PHRASES[nested] ? nested : 'tool';
				counts.set(nestedKey, (counts.get(nestedKey) ?? 0) + 1);
			}
		}
	}
	// Specific work first; the generic "used N tools" only fills in when space allows.
	const phrases = [...counts.entries()]
		.sort((a, b) => priority(a[0]) - priority(b[0]) || b[1] - a[1])
		.map(([kind, n]) => {
			const [one, many] = PHRASES[kind as ToolKind] ?? ['used a tool', 'used {n} tools'];
			return n === 1 ? one : many.replace('{n}', String(n));
		});
	let title: string;
	if (phrases.length === 0) title = thoughts > 0 ? 'Thought' : 'Worked';
	else if (phrases.length <= 3) title = phrases.join(', ');
	else title = `${phrases.slice(0, 2).join(', ')} and ${phrases.length - 2} more`;
	title = title.charAt(0).toUpperCase() + title.slice(1);
	return { title, steps, failed };
}

/** A subagent call without a result yet: in a live block, one still at work. */
function isWorkingSubagent(part: PartLike): boolean {
	if (part.state !== 'input-streaming' && part.state !== 'input-available') return false;
	return isToolPart(part) && describeTool(toolName(part), part.input).kind === 'subagent';
}

/** Latest steps a preview keeps, however many subagents are at work. */
const MIN_LATEST = 2;

export interface ActivityPreview<P extends PartLike = PartLike> {
	/** The steps to show, in timeline order. */
	visible: IndexedPart<P>[];
	hiddenCount: number;
	/** Position in `visible` the hidden steps were left out before. */
	gapAt: number;
}

/**
 * What a live block shows of a long run: the subagents still at work, however
 * long ago they started, and the latest other steps, about `limit` in total.
 */
export function previewActivity<P extends PartLike>(
	items: IndexedPart<P>[],
	limit: number
): ActivityPreview<P> {
	const others = items.filter((item) => !isWorkingSubagent(item.part));
	const keep = Math.max(limit - (items.length - others.length), MIN_LATEST);
	const hiddenCount = Math.max(0, others.length - keep);
	if (hiddenCount === 0) return { visible: items, hiddenCount, gapAt: 0 };
	const hidden = new Set(others.slice(0, hiddenCount));
	const visible = items.filter((item) => !hidden.has(item));
	return { visible, hiddenCount, gapAt: visible.indexOf(others[hiddenCount]) };
}

/** When a reasoning step ran, if its source recorded it (coding-agent items do). */
export interface ReasoningTiming {
	startedAt: number | null;
	completedAt: number | null;
}

export function reasoningTiming(part: PartLike): ReasoningTiming {
	const meta = (part as { providerMetadata?: { t3?: Record<string, unknown> } }).providerMetadata
		?.t3;
	const ms = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
	return { startedAt: ms(meta?.startedAt), completedAt: ms(meta?.completedAt) };
}
