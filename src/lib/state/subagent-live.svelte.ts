// The live state of Chatty's own subagents (`run_subagent`), looked up by the
// call that started them. The chat's row and its subagent panel both read it;
// one poll per call serves every reader, gentle on a local server.

import { SvelteMap } from 'svelte/reactivity';
import type { SubagentInfo } from '$lib/subagent-tool.js';

const found = new SvelteMap<string, SubagentInfo>();

type Watch = { followers: number; timer?: ReturnType<typeof setTimeout>; stopped: boolean };
// eslint-disable-next-line svelte/prefer-svelte-reactivity -- bookkeeping, nothing renders from it
const watches = new Map<string, Watch>();

const keyOf = (parent: string, toolCallId: string) => `${parent}\u0000${toolCallId}`;

async function lookUp(parent: string, toolCallId: string): Promise<SubagentInfo | null> {
	const query = new URLSearchParams({ parent, toolCallId });
	const res = await fetch(`/api/subagents?${query}`).catch(() => null);
	if (!res?.ok) return null;
	const body = (await res.json().catch(() => null)) as { subagent: SubagentInfo | null } | null;
	return body?.subagent ?? null;
}

/** The subagent the call started, once a lookup found it. */
export function liveSubagent(parent: string, toolCallId: string): SubagentInfo | null {
	return found.get(keyOf(parent, toolCallId)) ?? null;
}

/**
 * Keeps following the subagent while its call works: slower while it hasn't
 * started yet, a steady pace once it has. Returns the unsubscribe; the poll
 * stops when the last follower leaves.
 */
export function followSubagent(parent: string, toolCallId: string): () => void {
	const key = keyOf(parent, toolCallId);
	let watch = watches.get(key);
	if (watch) {
		watch.followers++;
	} else {
		const own: Watch = { followers: 1, stopped: false };
		watch = own;
		watches.set(key, own);
		let delay = 1500;
		const look = async () => {
			const subagent = await lookUp(parent, toolCallId);
			if (own.stopped) return;
			if (subagent) found.set(key, subagent);
			own.timer = setTimeout(look, subagent ? 2500 : delay);
			if (!subagent) delay = Math.min(delay * 1.5, 5000);
		};
		own.timer = setTimeout(look, 400);
	}
	const current = watch;
	let left = false;
	return () => {
		if (left) return;
		left = true;
		if (--current.followers > 0) return;
		current.stopped = true;
		clearTimeout(current.timer);
		watches.delete(key);
	};
}

// eslint-disable-next-line svelte/prefer-svelte-reactivity -- bookkeeping, nothing renders from it
const lookingOnce = new Set<string>();

/** Looks the subagent up once (a call cut off before its report), unless it's known or followed. */
export function lookUpSubagentOnce(parent: string, toolCallId: string): void {
	const key = keyOf(parent, toolCallId);
	if (watches.has(key) || found.has(key) || lookingOnce.has(key)) return;
	lookingOnce.add(key);
	void lookUp(parent, toolCallId).then((subagent) => {
		lookingOnce.delete(key);
		if (subagent) found.set(key, subagent);
	});
}
