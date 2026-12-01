import { SvelteMap } from 'svelte/reactivity';
import type { PrivacyCheck } from '$lib/private-data.js';
import { onServerEvent, onServerEventResync } from '$lib/state/events.svelte.js';

/**
 * The automatic privacy checks of messages and replies, as the server reports
 * them (`conversation.privacy_check`), so the chat can show what is being
 * checked and what came of it. Kept for the app's lifetime, not per chat view:
 * a new chat's first message is checked while the view still settles in.
 * Nothing is stored: after a reload only the privacy notices (saved in the
 * replies) say what a check found.
 */
const checks = new SvelteMap<string, PrivacyCheck>();
const key = (conversationId: string, messageId: string) => `${conversationId}\n${messageId}`;

/** A pause was already shown: later paused turns don't repeat it. */
let inPause = false;
let listening = false;

/** Starts listening once; later calls do nothing. */
export function trackPrivacyChecks(): void {
	if (listening) return;
	listening = true;
	onServerEvent((event) => {
		if (event.type !== 'conversation.privacy_check') return;
		const repeat = event.state === 'paused' && inPause;
		inPause = event.state === 'paused';
		// `checking` always starts afresh: an edit re-checks the message under its id.
		checks.set(key(event.conversationId, event.messageId), {
			kind: event.kind,
			state: event.state,
			labels: event.labels,
			promoted: event.promoted,
			unread: event.unread,
			repeat
		});
	});
	// Events may have been missed while disconnected: rather than spin forever,
	// a check still under way is dropped (its final event still lands if it comes).
	onServerEventResync(() => {
		for (const [k, check] of checks) {
			if (check.state === 'checking' || check.state === 'late') checks.delete(k);
		}
	});
}

export function privacyCheckOf(
	conversationId: string,
	messageId: string
): PrivacyCheck | undefined {
	return checks.get(key(conversationId, messageId));
}

/**
 * A check of this chat still holding up its turn: the new message's, or the
 * previous reply's, which the server finishes before it checks the message.
 */
export function pendingPrivacyCheck(conversationId: string): PrivacyCheck | undefined {
	let found: PrivacyCheck | undefined;
	const prefix = `${conversationId}\n`;
	for (const [k, check] of checks) {
		if (!k.startsWith(prefix) || check.state !== 'checking') continue;
		if (check.kind === 'message') return check;
		found = check;
	}
	return found;
}

/** Test-only. */
export function resetPrivacyChecks(): void {
	checks.clear();
	inPause = false;
}
