import { flushSync } from 'svelte';
import { describe, expect, it, vi } from 'vitest';
import { streamed } from './streamed.svelte.js';

describe('streamed', () => {
	it('gives a value that came with the page at once', () => {
		const stop = $effect.root(() => {
			const tools = streamed(() => 'tools');
			expect([tools.current, tools.pending]).toEqual(['tools', false]);
		});
		stop();
	});

	it('keeps the last value while a newer one streams in, and ignores superseded ones', async () => {
		const resolvers: Array<(v: string) => void> = [];
		const promise = () => new Promise<string>((r) => resolvers.push(r));
		let source = $state.raw<string | Promise<string>>(promise());
		let tools!: ReturnType<typeof streamed<string>>;
		const stop = $effect.root(() => {
			tools = streamed(() => source);
		});
		flushSync();
		expect([tools.current, tools.pending]).toEqual([undefined, true]);
		resolvers[0]('first');
		await vi.waitFor(() => expect([tools.current, tools.pending]).toEqual(['first', false]));

		source = promise();
		flushSync();
		expect([tools.current, tools.pending]).toEqual(['first', true]);
		source = promise();
		flushSync();
		resolvers[1]('superseded');
		resolvers[2]('newest');
		await vi.waitFor(() => expect([tools.current, tools.pending]).toEqual(['newest', false]));
		stop();
	});
});
