/**
 * Chats whose automatic privacy check (chat-check.ts) is still running, late
 * ones included. Kept apart, without imports, so the conversations repo can
 * leave them out of public searches without depending on the check itself.
 */
const running = new Map<string, number>();

export function markCheckRunning(conversationId: string): void {
	running.set(conversationId, (running.get(conversationId) ?? 0) + 1);
}

export function markCheckDone(conversationId: string): void {
	const left = (running.get(conversationId) ?? 1) - 1;
	if (left > 0) running.set(conversationId, left);
	else running.delete(conversationId);
}

/** Conversations whose classification is still running: a late answer may make them private. */
export function inFlightChatChecks(): string[] {
	return [...running.keys()];
}

/** Test-only. */
export function clearInFlightChecks(): void {
	running.clear();
}
