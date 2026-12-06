import { getContext, setContext } from 'svelte';
import type { CodingEnvironment } from '$lib/coding-environments.js';
import type { Agent } from '$lib/types.js';

/**
 * What the chat view tells the cards inside its messages: which chat they are
 * in (subagent rows look their subagent up by it), where a coding task
 * proposed in it can be started, and how a card sends a reply.
 */
export interface ChatViewContext {
	conversationId: string;
	codingEnvironments: CodingEnvironment[];
	/** The user's own coding agents. */
	codingAgents: Agent[];
	/** Sends a message as the user, like typing it (generative UI buttons use it). */
	sendMessage?: (text: string) => void;
}

const KEY = Symbol('chat-view');

export function setChatViewContext(get: () => ChatViewContext): void {
	setContext(KEY, get);
}

/** Undefined outside a chat view (agent run and subagent transcripts, previews). */
export function getChatViewContext(): (() => ChatViewContext) | undefined {
	return getContext<(() => ChatViewContext) | undefined>(KEY);
}
