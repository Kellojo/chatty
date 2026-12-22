// Where a subagent's own chat is: Chatty's subagents have a conversation, a
// coding task's have a thread on T3, reached through the task and the call.

import { resolve } from '$app/paths';

export const subagentHref = (subagentId: string): string =>
	resolve('/(app)/subagents/[id]', { id: subagentId });

/** Null when the subagent works on another machine, where its chat can't be read. */
export const codingSubagentHref = (
	conversationId: string,
	toolCallId: string,
	input: unknown
): string | null =>
	(input as { remote?: unknown } | null | undefined)?.remote === true
		? null
		: `${resolve('/(app)/chat/[id]/subagent', { id: conversationId })}?${new URLSearchParams({ call: toolCallId })}`;

/** The link to it, worded alike everywhere. */
export const subagentLink = (href: string, working: boolean) =>
	working
		? { href, label: 'Watch live', live: true, primary: true }
		: { href, label: 'Open transcript' };
