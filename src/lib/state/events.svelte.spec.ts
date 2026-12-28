import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { onServerEventResync, startServerEvents } from './events.svelte.js';

class FakeEventSource extends EventTarget {
	static CLOSED = 2;
	static all: FakeEventSource[] = [];
	readyState = 1;
	onopen: (() => void) | null = null;
	onmessage: ((e: MessageEvent) => void) | null = null;
	constructor() {
		super();
		FakeEventSource.all.push(this);
	}
	close() {
		this.readyState = 2;
	}
	ping() {
		this.dispatchEvent(new Event('ping'));
	}
}

describe('server events', () => {
	let stop: () => void;
	const streams = FakeEventSource.all;

	beforeEach(() => {
		vi.useFakeTimers();
		vi.stubGlobal('EventSource', FakeEventSource);
		streams.length = 0;
		stop = startServerEvents();
	});
	afterEach(() => {
		stop();
		vi.unstubAllGlobals();
		vi.useRealTimers();
	});

	it('replaces a stream that went silent and resyncs', () => {
		const resync = vi.fn();
		const off = onServerEventResync(resync);
		streams[0].onopen?.();
		streams[0].ping();
		vi.advanceTimersByTime(25_000);
		streams[0].ping();
		vi.advanceTimersByTime(30_000);
		expect(streams.length).toBe(1);

		vi.advanceTimersByTime(20_000);
		expect(streams.length).toBe(2);
		expect(streams[0].readyState).toBe(2);
		expect(resync).not.toHaveBeenCalled();
		streams[1].onopen?.();
		expect(resync).toHaveBeenCalledOnce();
		off();
	});

	it('reopens a stream the browser gave up on', () => {
		streams[0].readyState = FakeEventSource.CLOSED;
		vi.advanceTimersByTime(10_000);
		expect(streams.length).toBe(2);
	});
});
