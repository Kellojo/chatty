/**
 * Shared (server-free) pieces of the code_exec tool: its name, and the tool calls a script made
 * through `callTool`, which ride along on its output for the chat to show (never for the model).
 */

export const CODE_EXEC_TOOL = 'code_exec';

export type NestedToolCallStatus = 'running' | 'done' | 'failed' | 'stopped';

/** One tool call a code_exec script made. */
export interface NestedToolCall {
	/** The call's toolCallId (`<parent>:<n>`). */
	id: string;
	tool: string;
	server: string;
	status: NestedToolCallStatus;
	/** Epoch ms, for a live elapsed time while it runs. */
	startedAt: number;
	durationMs?: number;
	/** The call's input as JSON, cut short (final output only). */
	input?: string;
	/** Why it failed (final output only). */
	error?: string;
	/** The start of what it returned (final output only). */
	preview?: string;
}

/** Reads the nested tool calls off a code_exec output; [] when there are none. */
export function readNestedToolCalls(output: unknown): NestedToolCall[] {
	if (!output || typeof output !== 'object') return [];
	const calls = (output as { toolCalls?: unknown }).toolCalls;
	if (!Array.isArray(calls)) return [];
	return calls.filter(
		(c): c is NestedToolCall =>
			!!c &&
			typeof c === 'object' &&
			typeof (c as NestedToolCall).id === 'string' &&
			typeof (c as NestedToolCall).tool === 'string'
	);
}

/**
 * One line for a script's tool calls: "Calling X… · 3 tool calls" while one runs,
 * "5 tool calls · 1 failed" after. Null without calls.
 */
export function nestedCallsSummary(calls: NestedToolCall[], running: boolean): string | null {
	if (calls.length === 0) return null;
	const count = `${calls.length} tool call${calls.length === 1 ? '' : 's'}`;
	const current = running ? calls.findLast((c) => c.status === 'running') : undefined;
	if (current) return `Calling ${current.tool}… · ${count}`;
	const failed = calls.filter((c) => c.status === 'failed').length;
	const stopped = calls.filter((c) => c.status === 'stopped' || c.status === 'running').length;
	const extra = [failed ? `${failed} failed` : '', stopped ? `${stopped} stopped` : '']
		.filter(Boolean)
		.join(' · ');
	return extra ? `${count} · ${extra}` : count;
}
