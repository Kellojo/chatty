// The chat's subagents at work, for the tray on its composer. Covers Chatty's
// own subagents (`run_subagent`) and a coding task's (mirrored from T3).

import { replyPreview, toolRefusal } from './agent-run-tool.js';
import {
	displayReport,
	parseSubagentToolResult,
	RUN_SUBAGENT_TOOL,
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

/** One subagent as the panel shows it. */
export interface SubagentView {
	phase: SubagentPhase;
	/** Still handing off: the call works, but the subagent hasn't been found yet. */
	starting: boolean;
	title: string;
	activity: string | null;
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
 * The subagent calls still at work, by what the messages say: a native one
 * while its reply is generated, a coding agent's while T3 reports it running
 * (that can outlast the reply, e.g. past a queued follow-up).
 */
export function workingSubagents(
	messages: readonly MessageLike[],
	activeMessageId: string | null
): SubagentCall[] {
	const calls: SubagentCall[] = [];
	for (const message of messages) {
		if (message.role !== 'assistant') continue;
		for (const part of message.parts) {
			if (!isTool(part) || !part.toolCallId || !incomplete(part)) continue;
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
			if (callRunning(call)) calls.push(call);
		}
	}
	return calls;
}

/** How the call reads now; `live` is a native subagent's looked-up state. */
export function subagentView(call: SubagentCall, live: SubagentInfo | null): SubagentView {
	const a = args(call.part);
	if (!call.native) {
		const running = callRunning(call);
		const phase: SubagentPhase = running
			? 'running'
			: incomplete(call.part)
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
			startedAt: num(a.startedAt),
			endedAt: num(a.completedAt)
		};
	}

	const title =
		typeof a.description === 'string' && a.description.trim() ? a.description.trim() : 'Subagent';
	const result =
		call.part.state === 'output-available' ? parseSubagentToolResult(call.part.output) : null;
	const refusal = result ? null : (toolRefusal(call.part as never)?.reason ?? null);
	const base = {
		title,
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
	const progress = live?.progress;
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
