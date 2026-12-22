// The Markdown engine (Streamdown with Shiki, KaTeX and the OpenUI widgets) is by far
// the largest part of the client, and the server has already rendered every message.
// So pages become interactive without it: it loads afterwards, and each message is
// then hydrated on its own (see lazy-markdown.svelte).
import type { Component, ComponentProps } from 'svelte';
import type MarkdownComponent from './markdown.svelte';

export type MarkdownProps = ComponentProps<typeof MarkdownComponent>;
type Engine = Component<MarkdownProps>;

let loaded = $state.raw<Engine | null>(null);
let loading: Promise<Engine> | null = null;

/** The engine once it has loaded; null before. Reactive. */
export function markdownEngine(): Engine | null {
	return loaded;
}

/** Loads the engine (once). A failed load, e.g. offline, is tried again on the next call. */
export function loadMarkdownEngine(): Promise<Engine> {
	loading ??= import('./markdown.svelte').then(
		(module) => (loaded = module.default as Engine),
		(e) => {
			loading = null;
			throw e;
		}
	);
	return loading;
}

// Hydrating a long chat in one go would block the page for a while, so messages take
// turns: the newest (last on the page, where chats open) first, a few milliseconds
// at a time.
const SLICE_MS = 12;
const queue: (() => void)[] = [];
let running = false;

function runQueue() {
	const end = performance.now() + SLICE_MS;
	while (queue.length > 0 && performance.now() < end) queue.pop()!();
	if (queue.length > 0) setTimeout(runQueue, 0);
	else running = false;
}

/** Queues a message's hydration. Returns a function that takes it off the queue. */
export function queueHydration(job: () => void): () => void {
	queue.push(job);
	if (!running) {
		running = true;
		setTimeout(runQueue, 0);
	}
	return () => {
		const index = queue.indexOf(job);
		if (index !== -1) queue.splice(index, 1);
	};
}
