import { SvelteSet } from 'svelte/reactivity';
import { invalidateWhenIdle } from '$lib/state/invalidate-when-idle.js';
import type { ServerEvent } from '$lib/types.js';

type Listener = (event: ServerEvent) => void;

const listeners = new SvelteSet<Listener>();
const resyncListeners = new SvelteSet<() => void>();
let source: EventSource | null = null;
let connectedOnce = false;
/** When the open stream last carried anything; null until its first ping. */
let lastSeen: number | null = null;
let watchdog: ReturnType<typeof setInterval> | null = null;

/** The server pings every 25s; silent for longer than this, the stream is dead. */
const SILENT_MS = 35_000;
const CHECK_MS = 10_000;

export function onServerEvent(listener: Listener): () => void {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

export function onServerEventResync(listener: () => void): () => void {
	resyncListeners.add(listener);
	return () => {
		resyncListeners.delete(listener);
	};
}

export function startServerEvents(): () => void {
	if (source) return stopServerEvents;
	connect();
	watchdog = setInterval(reconnectIfDead, CHECK_MS);
	document.addEventListener('visibilitychange', reconnectIfDead);
	window.addEventListener('online', reconnectIfDead);
	return stopServerEvents;
}

/**
 * Opens a new stream when the current one is dead. The browser reconnects by itself after most
 * drops, but not after an HTTP error (a restarting server behind a proxy), and a phone can resume
 * the app with a stream that still looks open and never delivers anything again.
 */
function reconnectIfDead() {
	if (!source || document.visibilityState !== 'visible') return;
	const silent = lastSeen !== null && Date.now() - lastSeen > SILENT_MS;
	if (!silent && source.readyState !== EventSource.CLOSED) return;
	source.close();
	connect();
}

function connect() {
	const events = new EventSource('/api/events');
	source = events;
	lastSeen = null;
	events.addEventListener('ping', () => {
		if (source === events) lastSeen = Date.now();
	});
	events.onopen = () => {
		if (source !== events) return;
		if (connectedOnce) {
			void invalidateWhenIdle();
			for (const listener of [...resyncListeners]) {
				try {
					listener();
				} catch (e) {
					console.error('Server event resync listener failed', e);
				}
			}
		}
		connectedOnce = true;
	};
	events.onmessage = (msg) => {
		if (source !== events) return;
		if (lastSeen !== null) lastSeen = Date.now();
		let event: ServerEvent;
		try {
			event = JSON.parse(msg.data) as ServerEvent;
		} catch {
			return;
		}
		for (const listener of [...listeners]) {
			try {
				listener(event);
			} catch (e) {
				console.error('Server event listener failed', e);
			}
		}
	};
}

function stopServerEvents() {
	if (watchdog) clearInterval(watchdog);
	watchdog = null;
	document.removeEventListener('visibilitychange', reconnectIfDead);
	window.removeEventListener('online', reconnectIfDead);
	source?.close();
	source = null;
	connectedOnce = false;
}
