import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import SubagentCard from './SubagentCard.svelte';
import type { SubagentCall } from '$lib/subagent-overview.js';

const report = (status: string, body: Record<string, unknown>) => ({
	content: [
		{ type: 'text', text: JSON.stringify({ status, conversationId: 'c', startedAt: 0, ...body }) }
	]
});
const call = (toolCallId: string, output?: unknown): SubagentCall => ({
	toolCallId,
	messageId: 'm1',
	native: true,
	active: true,
	part: {
		type: 'dynamic-tool',
		toolName: 'run_subagent',
		toolCallId,
		state: output ? 'output-available' : 'input-available',
		input: { description: `Task ${toolCallId}` },
		output
	}
});
const done = (id: string) =>
	call(id, report('completed', { result: `Found ${id}`, endedAt: 9000 }));
const failed = (id: string) => call(id, report('failed', { error: 'No access', endedAt: 9000 }));

const requests: string[] = [];
let activeAt = 0;

beforeEach(() => {
	requests.length = 0;
	activeAt = Date.now();
	vi.stubGlobal(
		'fetch',
		vi.fn(async (url: string, init?: RequestInit) => {
			requests.push(`${init?.method ?? 'GET'} ${url}`);
			const id = /toolCallId=([^&]+)/.exec(url)?.[1];
			return Response.json({
				subagent: id && {
					id: `sub-${id}`,
					status: 'running',
					startedAt: activeAt - 1000,
					progress: { steps: 1, current: `Read ${id}`, recent: [`Read ${id}`], activeAt }
				}
			});
		})
	);
});
afterEach(() => vi.unstubAllGlobals());

let chat = 0;
/** The card in its own chat, unfolded (it starts as a line where there's no room beside it). */
async function show(calls: SubagentCall[]) {
	const props = { conversationId: `chat-${++chat}`, scrollEl: null };
	const screen = render(SubagentCard, { ...props, calls });
	const card = () => screen.container.querySelector<HTMLElement>('[role="group"]');
	return {
		card,
		text: () => card()?.innerText ?? '',
		button: (name: string) => card()!.querySelector<HTMLElement>(`button[aria-label^="${name}"]`),
		update: (next: SubagentCall[]) => screen.rerender({ ...props, calls: next }),
		screen
	};
}
const open = (view: Awaited<ReturnType<typeof show>>) =>
	view.button('Show subagent details')?.click();

describe('SubagentCard', () => {
	it("stays away for a chat's subagents that finished earlier", async () => {
		const view = await show([done('a')]);
		await new Promise((r) => setTimeout(r, 100));
		expect(view.card()).toBeNull();
	});

	it('shows the one at work, moves to a failure, and keeps a picked one', async () => {
		const view = await show([call('a'), call('b')]);
		await expect.poll(view.card).not.toBeNull();
		open(view);
		await expect.poll(view.text, { timeout: 3000 }).toContain('Read a');
		await view.update([call('a'), failed('b')]);
		await expect.poll(view.text).toContain('No access');
		view.button('Task a')!.click();
		await expect.poll(view.text).toContain('Read a');
		await view.update([failed('a'), failed('b')]);
		await expect.poll(view.text).toContain('Task a');
	});

	it('stops the shown subagent and keeps keyboard focus once Stop is gone', async () => {
		const view = await show([call('a'), call('b')]);
		await expect.poll(view.card).not.toBeNull();
		open(view);
		await expect.poll(() => view.button('Stop Task a'), { timeout: 3000 }).not.toBeNull();
		view.button('Stop Task a')!.focus();
		view.button('Stop Task a')!.click();
		await expect.poll(() => requests).toContain('POST /api/subagents/sub-a/stop');
		view.button('Task a')!.click();
		view.button('Stop Task a')!.focus();
		await view.update([call('a', report('stopped', { endedAt: 9000 })), call('b')]);
		await expect.poll(() => view.button('Stop')).toBeNull();
		expect(document.activeElement).toBe(view.button('Fold subagents'));
	});

	it('leaves when closed, and with the next message', async () => {
		const view = await show([call('a')]);
		await expect.poll(view.card).not.toBeNull();
		await view.update([done('a')]);
		await expect.poll(() => view.button('Close subagents')).not.toBeNull();
		view.button('Close subagents')!.click();
		await expect.poll(view.card).toBeNull();
		await view.update([call('b')]);
		await expect.poll(view.card).not.toBeNull();
		await view.update([]);
		await expect.poll(view.card).toBeNull();
	});

	it("shows a coding subagent's latest image, and the ones before it in the viewer", async () => {
		const pixel = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
		vi.stubGlobal(
			'fetch',
			vi.fn(async (url: string) => {
				requests.push(url);
				return Response.json({
					steps: 12,
					recent: ['Edited helm.gd', 'Read two.png'],
					images: ['one.png', 'two.png'].map((name) => ({
						id: name,
						name,
						url: pixel,
						thumbUrl: pixel,
						at: Date.now()
					}))
				});
			})
		);
		const coding: SubagentCall = {
			toolCallId: 'sub/1',
			messageId: 'm1',
			native: false,
			active: true,
			part: {
				type: 'dynamic-tool',
				toolName: 'subagent',
				toolCallId: 'sub/1',
				state: 'input-available',
				input: { description: 'Build the helm', running: true, progress: 'Reading two.png' }
			}
		};
		const view = await show([coding]);
		await expect.poll(view.card).not.toBeNull();
		open(view);
		await expect.poll(() => view.button('Open two.png')).not.toBeNull();
		expect(requests[0]).toMatch(/\/subagent\/activity\?call=sub%2F1$/);
		expect(view.text()).toContain('12 steps');
		expect(view.text()).toContain('Edited helm.gd');
		view.button('Open two.png')!.click();
		const viewer = () => document.querySelector<HTMLElement>('[role="dialog"]');
		await expect.poll(() => viewer()?.innerText ?? '').toContain('2 of 2');
		viewer()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
		await expect.poll(() => viewer()?.innerText ?? '').toContain('1 of 2');
		viewer()!.querySelector<HTMLElement>('[aria-label="Close"]')!.click();
		// Nothing new was said about it: not asked again.
		expect(requests).toHaveLength(1);
	});

	it('says when one goes quiet', async () => {
		activeAt = Date.now() - 5 * 60_000;
		const view = await show([call('a')]);
		await expect
			.poll(() => view.screen.container.querySelector('[aria-live]')?.textContent, {
				timeout: 3000
			})
			.toContain('Nothing new from subagent Task a');
	});
});
