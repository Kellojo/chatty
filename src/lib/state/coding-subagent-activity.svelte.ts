// The steps and images of a coding task's subagents, read from T3 when the chat
// shows they moved on. T3 has to read the subagent's whole thread for it, so one
// subagent is asked about at most every few seconds and never without news.

import { SvelteMap } from 'svelte/reactivity';
import type { CodingSubagentActivity } from '$lib/subagent-tool.js';

const MIN_INTERVAL_MS = 4000;

const found = new SvelteMap<string, CodingSubagentActivity>();

interface Entry {
	/** What the chat said about the subagent when it was last asked for. */
	seen: string;
	wanted: string;
	busy: boolean;
	lastAt: number;
}
// eslint-disable-next-line svelte/prefer-svelte-reactivity -- bookkeeping, nothing renders from it
const entries = new Map<string, Entry>();

const keyOf = (conversationId: string, call: string) => `${conversationId}\u0000${call}`;

export function codingSubagentActivity(
	conversationId: string,
	call: string
): CodingSubagentActivity | null {
	return found.get(keyOf(conversationId, call)) ?? null;
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Resolves once the tab is looked at: a background one has nobody to show images to. */
function tabVisible(): Promise<void> {
	if (!document.hidden) return Promise.resolve();
	return new Promise((resolve) => {
		const check = () => {
			if (document.hidden) return;
			document.removeEventListener('visibilitychange', check);
			resolve();
		};
		document.addEventListener('visibilitychange', check);
	});
}

/** Asks again if `news` (anything that changes as the subagent works) differs from last time. */
export function refreshCodingSubagent(conversationId: string, call: string, news: string): void {
	const key = keyOf(conversationId, call);
	let entry = entries.get(key);
	if (!entry) {
		entry = { seen: '', wanted: '', busy: false, lastAt: 0 };
		entries.set(key, entry);
	}
	entry.wanted = news;
	if (!entry.busy && entry.wanted !== entry.seen) void run(key, conversationId, call, entry);
}

async function run(key: string, conversationId: string, call: string, entry: Entry) {
	entry.busy = true;
	try {
		while (entry.wanted !== entry.seen) {
			await wait(Math.max(0, entry.lastAt + MIN_INTERVAL_MS - Date.now()));
			await tabVisible();
			entry.seen = entry.wanted;
			entry.lastAt = Date.now();
			const res = await fetch(
				`/api/coding/tasks/${encodeURIComponent(conversationId)}/subagent/activity?${new URLSearchParams({ call })}`
			).catch(() => null);
			// Without an answer the card keeps showing what the chat itself says.
			if (!res?.ok) continue;
			const body = (await res.json().catch(() => null)) as CodingSubagentActivity | null;
			if (body && Array.isArray(body.images)) found.set(key, body);
		}
	} finally {
		entry.busy = false;
	}
}
