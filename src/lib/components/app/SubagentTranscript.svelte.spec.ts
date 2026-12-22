import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import CodingSubagentPage from '../../../routes/(app)/chat/[id]/subagent/+page.svelte';

vi.mock('stick-to-bottom-svelte', () => ({
	StickToBottom: class {
		isAtBottom = true;
		isNearBottom = true;
		escapedFromLock = false;
		scrollTop = 0;
		targetScrollTop = 0;
		scrollToBottom() {
			return Promise.resolve(true);
		}
		stopScroll() {}
	}
}));

const message = (id: string, role: string, parts: unknown[]) => ({
	id,
	conversationId: 'chat 1',
	role,
	parts,
	status: 'complete',
	error: null,
	usage: null,
	createdAt: 0
});
const command = {
	type: 'dynamic-tool',
	toolName: 'run_command',
	toolCallId: 'step%3A1',
	state: 'output-available',
	input: { command: 'rg export' },
	output: { exitCode: 0, note: 'Output not loaded' }
};
const transcript = (status: string, ...parts: unknown[]) => ({
	subagent: {
		id: 'task%3A1',
		description: 'Find unused exports',
		parentId: 'chat 1',
		parentTitle: 'Clean up',
		parentIsChat: true,
		status,
		startedAt: 0,
		endedAt: status === 'running' ? null : 9000,
		error: null,
		progress: null
	},
	messages: [
		message('m1', 'user', [{ type: 'text', text: 'Search src/lib.' }]),
		message('m2', 'assistant', parts)
	]
});
const show = (data: ReturnType<typeof transcript>) =>
	render(CodingSubagentPage, { data: { ...data, timeFormat: 'auto' } as never });

afterEach(() => vi.unstubAllGlobals());

describe("A coding task's subagent page", () => {
	it('follows it until it ends, without offering to stop it', { timeout: 20_000 }, async () => {
		const fetched = vi.fn(async () =>
			Response.json(transcript('completed', command, { type: 'text', text: 'Found 4.' }))
		);
		vi.stubGlobal('fetch', fetched);
		const { container } = show(transcript('running', command));
		expect(container.textContent).toContain('Search src/lib.');
		expect(container.textContent).not.toContain('Stop');
		await expect.poll(() => container.textContent, { timeout: 15_000 }).toContain('Found 4.');
		expect(fetched).toHaveBeenCalledExactlyOnceWith(
			'/api/coding/tasks/chat%201/subagent?call=task%253A1'
		);
	});

	it('says when it cannot be reached, until it can again', { timeout: 20_000 }, async () => {
		let up = false;
		vi.stubGlobal(
			'fetch',
			vi.fn(async () =>
				up ? Response.json(transcript('running', command)) : new Response(null, { status: 502 })
			)
		);
		const { container } = show(transcript('running', command));
		const status = () => container.querySelector('[role="status"]')?.textContent?.trim();
		expect(status()).toBe('');
		await expect.poll(status, { timeout: 12_000 }).toContain("Can't reach the subagent");
		up = true;
		await expect.poll(status, { timeout: 5000 }).toBe('');
	});

	it('keeps asking when T3 rejects the token, which can be fixed', async () => {
		const fetched = vi.fn(async () => Response.json({ message: 'Rejected' }, { status: 403 }));
		vi.stubGlobal('fetch', fetched);
		const { container } = show(transcript('running', command));
		await expect.poll(() => fetched.mock.calls.length, { timeout: 8000 }).toBeGreaterThan(1);
		expect(container.textContent).not.toContain('No more updates');
	});

	it('stops asking once the subagent is gone', async () => {
		const fetched = vi.fn(async () =>
			Response.json({ message: 'Subagent not found' }, { status: 404 })
		);
		vi.stubGlobal('fetch', fetched);
		const { container } = show(transcript('running', command));
		await expect
			.poll(() => container.textContent, { timeout: 5000 })
			.toContain("No more updates. This subagent's chat is no longer available");
		expect(container.textContent).toContain('Status unknown');
		expect(container.textContent).not.toContain('working for');
		await new Promise((r) => setTimeout(r, 3000));
		expect(fetched).toHaveBeenCalledOnce();
	});

	it('loads the output of a step that finishes while it is open', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn(async (url: string) =>
				Response.json(
					url.includes('/output') ? { output: 'export const a' } : transcript('running', command)
				)
			)
		);
		const { container } = show(
			transcript('running', { ...command, output: undefined, state: 'input-available' })
		);
		[...container.querySelectorAll('button')]
			.find((b) => b.textContent?.includes('rg export'))!
			.click();
		await expect.poll(() => container.textContent, { timeout: 5000 }).toContain('export const a');
	});

	it("loads a step's output when it's opened, and again after a failure", async () => {
		const answers = [
			Response.json({ message: 'Server unreachable' }, { status: 502 }),
			Response.json({ output: 'export const a' })
		];
		const fetched = vi.fn(async () => answers.shift()!);
		vi.stubGlobal('fetch', fetched);
		const { container } = show(transcript('completed', command));
		const button = (text: string) =>
			[...container.querySelectorAll('button')].find((b) => b.textContent?.includes(text));
		expect(fetched).not.toHaveBeenCalled();
		button('rg export')!.click();
		await expect.poll(() => container.textContent).toContain("the coding machine can't be reached");
		button('Try again')!.click();
		await expect.poll(() => container.textContent).toContain('export const a');
		expect(fetched).toHaveBeenLastCalledWith(
			'/api/coding/tasks/chat%201/subagent/output?call=task%253A1&step=step%253A1'
		);
	});
});
