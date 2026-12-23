// The chat's subagents, for the card beside its composer. Covers Chatty's own
// (`run_subagent`) and a coding task's (mirrored from T3).

import { replyPreview, toolRefusal } from './agent-run-tool.js';
import {
	displayReport,
	parseSubagentToolResult,
	RUN_SUBAGENT_TOOL,
	type CodingSubagentActivity,
	type SubagentImage,
	type SubagentInfo
} from './subagent-tool.js';
import { describeTool, subagentActivity, toolFailed, type SubagentPhase } from './tool-meta.js';

interface PartLike {
	type: string;
	toolName?: string;
	toolCallId?: string;
	state?: string;
	input?: unknown;
	output?: unknown;
	errorText?: string;
}

interface MessageLike {
	id: string;
	role: string;
	parts: PartLike[];
}

/** A subagent call as the messages have it. */
export interface SubagentCall {
	toolCallId: string;
	messageId: string;
	/** Chatty's own `run_subagent` (its live state is looked up), or a coding agent's. */
	native: boolean;
	part: PartLike;
	/** The reply it belongs to is still being generated. */
	active: boolean;
}

export interface SubagentStep {
	n: number | null;
	text: string;
}

/** One subagent as the card shows it. */
export interface SubagentView {
	phase: SubagentPhase;
	/** Still handing off: the call works, but the subagent hasn't been found yet. */
	starting: boolean;
	title: string;
	activity: string | null;
	/** Its latest steps, oldest first; `n` is null where steps aren't counted (coding agents). */
	steps: SubagentStep[];
	/** Steps taken so far; null where that isn't known. */
	stepCount: number | null;
	/** The images it looked at, oldest first. */
	images: SubagentImage[];
	/** When it last produced anything (ms), if known. */
	activeAt: number | null;
	startedAt: number | null;
	endedAt: number | null;
}

const toolName = (part: PartLike) =>
	part.type === 'dynamic-tool' ? (part.toolName ?? '') : part.type.slice('tool-'.length);

const isTool = (part: PartLike) => part.type === 'dynamic-tool' || part.type.startsWith('tool-');

const incomplete = (part: PartLike) =>
	part.state === 'input-streaming' || part.state === 'input-available';

const args = (part: PartLike) =>
	(part.input && typeof part.input === 'object' ? part.input : {}) as Record<string, unknown>;

/** Ended by the user or with its run, as T3 words it: not a failure. */
const cancelled = (part: PartLike) =>
	part.state === 'output-error' && /^(cancelled|interrupted)$/i.test(part.errorText ?? '');

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** "https://www.example.com/a?b=c" → "example.com/a": the part worth the panel's width. */
export function shortenUrls(text: string): string {
	return text.replace(/https?:\/\/(?:www\.)?([^\s?#]+)[^\s]*/g, (_, rest: string) =>
		rest.replace(/\/$/, '')
	);
}

/** Whether the call still works by what the messages say (a native one may outlive its reply). */
function callRunning(call: SubagentCall): boolean {
	if (!incomplete(call.part)) return false;
	return call.active || (!call.native && args(call.part).running === true);
}

/**
 * The subagents of the current turn, finished ones included: every call since
 * the user's last message. Earlier ones only while they still work by what the
 * messages say (a coding agent's can outlast its reply, e.g. past a queued
 * follow-up).
 */
export function currentSubagents(
	messages: readonly MessageLike[],
	activeMessageId: string | null
): SubagentCall[] {
	const calls: SubagentCall[] = [];
	const turnStart = messages.findLastIndex((m) => m.role === 'user');
	messages.forEach((message, i) => {
		if (message.role !== 'assistant') return;
		for (const part of message.parts) {
			if (!isTool(part) || !part.toolCallId) continue;
			if (i < turnStart && !incomplete(part)) continue;
			const name = toolName(part);
			const native = name === RUN_SUBAGENT_TOOL;
			if (!native && describeTool(name, part.input).kind !== 'subagent') continue;
			const call: SubagentCall = {
				toolCallId: part.toolCallId,
				messageId: message.id,
				native,
				part,
				active: message.id === activeMessageId
			};
			if (i > turnStart || callRunning(call)) calls.push(call);
		}
	});
	return calls;
}

/**
 * How the call reads now. `live` is a native subagent's looked-up state,
 * `coding` what T3 has of a coding agent's.
 */
export function subagentView(
	call: SubagentCall,
	live: SubagentInfo | null,
	coding: CodingSubagentActivity | null = null
): SubagentView {
	const a = args(call.part);
	if (!call.native) {
		const running = callRunning(call);
		const phase: SubagentPhase = running
			? 'running'
			: incomplete(call.part) || cancelled(call.part)
				? 'stopped'
				: toolFailed({ ...call.part, state: call.part.state ?? '' })
					? 'failed'
					: 'done';
		const display = describeTool(toolName(call.part), call.part.input);
		return {
			phase,
			starting: false,
			title: display.detail ?? display.label,
			activity: subagentActivity(
				call.part.input,
				call.part.state === 'output-error' ? call.part.errorText : call.part.output,
				phase
			),
			// Its own steps say more than T3's one-line progress, which cuts long commands short.
			steps: coding?.recent.length
				? coding.recent.map((text) => ({ n: null, text: shortenUrls(text) }))
				: typeof a.progress === 'string' && a.progress.trim()
					? [{ n: null, text: shortenUrls(a.progress.trim()) }]
					: [],
			stepCount: coding?.steps ?? null,
			images: coding?.images ?? [],
			activeAt: num(a.activeAt),
			startedAt: num(a.startedAt),
			endedAt: num(a.completedAt)
		};
	}

	const title =
		typeof a.description === 'string' && a.description.trim() ? a.description.trim() : 'Subagent';
	const result =
		call.part.state === 'output-available' ? parseSubagentToolResult(call.part.output) : null;
	const refusal = result ? null : (toolRefusal(call.part as never)?.reason ?? null);
	const progress = live?.progress;
	const base = {
		title,
		steps: (progress?.recent ?? []).map((text, i, all) => ({
			n: progress!.steps - all.length + i + 1,
			text: shortenUrls(text)
		})),
		stepCount: progress?.steps ?? null,
		images: live?.images ?? [],
		activeAt: progress?.activeAt ?? null,
		startedAt: result?.startedAt ?? live?.startedAt ?? null,
		endedAt: result?.endedAt ?? live?.endedAt ?? null
	};
	if (refusal) {
		return { ...base, phase: 'failed', starting: false, activity: refusal.split('\n')[0] };
	}
	if (result) {
		const phase: SubagentPhase =
			result.status === 'completed' ? 'done' : result.status === 'stopped' ? 'stopped' : 'failed';
		const activity =
			phase === 'done'
				? (replyPreview(result.result ? displayReport(result.result) : null) ??
					'Finished without a report')
				: phase === 'failed'
					? (result.error ?? 'The subagent failed').split('\n')[0]
					: 'Stopped before it finished';
		return { ...base, phase, starting: false, activity };
	}
	// The reply ended before the report came back; the subagent may still be at work.
	const running = callRunning(call) || live?.status === 'running';
	if (!running) {
		return {
			...base,
			phase: 'stopped',
			starting: false,
			activity: 'Stopped before it reported back'
		};
	}
	return {
		...base,
		phase: 'running',
		starting: !live,
		activity: !live
			? 'Handing off the task…'
			: progress?.current
				? `Step ${progress.steps} · ${shortenUrls(progress.current)}`
				: 'Working on it in its own context…'
	};
}

/** A subagent's state in one word; 'quiet' still runs, but nothing came from it for a while. */
export type SubagentStatus = 'starting' | 'working' | 'quiet' | 'done' | 'failed' | 'stopped';

/** How long without any output counts as quiet. */
export const QUIET_AFTER_MS = 2 * 60_000;
/** Coding agents report progress only now and then. */
export const CODING_QUIET_AFTER_MS = 5 * 60_000;

export function subagentStatus(view: SubagentView, native: boolean, at: number): SubagentStatus {
	if (view.phase !== 'running') return view.phase;
	if (view.starting) return 'starting';
	const limit = native ? QUIET_AFTER_MS : CODING_QUIET_AFTER_MS;
	return view.activeAt !== null && at - view.activeAt >= limit ? 'quiet' : 'working';
}

export const isRunning = (status: SubagentStatus) =>
	status === 'starting' || status === 'working' || status === 'quiet';

/** "1 failed, 2 working": what needs a look first. */
export function statusSummary(statuses: readonly SubagentStatus[]): string {
	const count = (...of: SubagentStatus[]) => statuses.filter((s) => of.includes(s)).length;
	return [
		[count('failed'), 'failed'],
		[count('quiet'), 'quiet'],
		[count('starting', 'working'), 'working'],
		[count('stopped'), 'stopped'],
		[count('done'), 'done']
	]
		.filter(([n]) => n)
		.map(([n, word]) => `${n} ${word}`)
		.join(', ');
}

/** Which subagent the card shows by itself, and what it has already drawn attention to. */
export interface SubagentFocus {
	id: string | null;
	/** It stays at least until then, though it isn't running (a failure being read). */
	holdUntil: number;
	/** The failures and quiet spells already shown, as `id:status`. */
	seen: ReadonlySet<string>;
}

export const NO_FOCUS: SubagentFocus = { id: null, holdUntil: 0, seen: new Set() };

/** How long a failure stays up before the card moves on to one still at work. */
export const FAILURE_HOLD_MS = 15_000;

/**
 * Moves the card on as things happen: to a subagent that just failed or went
 * quiet; otherwise it stays on the current one until that ends, then goes to
 * the next at work. Returns the same object when nothing changes.
 */
export function advanceFocus(
	focus: SubagentFocus,
	items: readonly { id: string; status: SubagentStatus }[],
	at: number
): SubagentFocus {
	const flags = items
		.filter((item) => item.status === 'failed' || item.status === 'quiet')
		.map((item) => ({ ...item, key: `${item.id}:${item.status}` }));
	const news = flags.find((flag) => !focus.seen.has(flag.key));
	// A flag that's gone (it went on working) may be raised again.
	const changed = news || focus.seen.size !== flags.length;
	const seen = changed ? new Set(flags.map((flag) => flag.key)) : focus.seen;
	if (news) {
		return { id: news.id, holdUntil: news.status === 'failed' ? at + FAILURE_HOLD_MS : 0, seen };
	}
	const current = items.find((item) => item.id === focus.id);
	const stays = current && (isRunning(current.status) || at < focus.holdUntil);
	const next = stays
		? current
		: (items.find((item) => item.status === 'quiet') ??
			items.find((item) => isRunning(item.status)) ??
			current ??
			items.at(-1));
	const id = next?.id ?? null;
	return id === focus.id && !changed ? focus : { ...focus, id, seen };
}
