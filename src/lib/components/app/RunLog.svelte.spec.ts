import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { jumpToSubagent } from './subagent-jump.js';
import SubagentCardHarness from './__shots__/SubagentCardHarness.svelte';
import RunLog from './RunLog.svelte';

const command = (id: string, value: string) => ({
	type: 'dynamic-tool',
	toolName: 'run_command',
	toolCallId: id,
	state: 'output-available',
	input: { command: value },
	output: { exitCode: 0, output: '' }
});
const items = [
	{ type: 'text', text: 'Checking where the voice bar sits in the layout. Then dark mode.' },
	command('c1', 'git status --short'),
	{ type: 'text', text: 'Now the typecheck, before I touch the listener.' },
	command('c2', 'pnpm check'),
	{
		type: 'dynamic-tool',
		toolName: 'subagent',
		toolCallId: 'c3',
		state: 'output-available',
		input: { description: 'Review the bar' },
		output: 'Looks right.'
	}
].map((part, index) => ({ part: part as never, index }));

describe('RunLog', () => {
	it('starts folded, then opens to every note with its steps below', async () => {
		const screen = render(RunLog, { items });
		const header = screen.getByRole('button', { name: /Ran 2 commands, ran a subagent/ });
		await expect.element(header).toHaveAttribute('aria-expanded', 'false');
		await expect.element(screen.getByText(/voice bar sits/)).not.toBeInTheDocument();

		await header.click();
		await expect.element(screen.getByText(/voice bar sits.*Then dark mode/)).toBeInTheDocument();
		await expect.element(screen.getByText('git status --short')).toBeInTheDocument();
		await expect.element(screen.getByText('pnpm check')).toBeInTheDocument();
	});

	it('counts the earlier updates while the run goes on', async () => {
		const screen = render(RunLog, { items, active: true });
		await expect
			.element(screen.getByRole('button', { name: /Working.*2 earlier updates/ }))
			.toBeInTheDocument();
	});

	it('shows how long a regular chat worked, from the reply as a whole', async () => {
		const step = (id: string) => [{ type: 'step-start' }, command(id, `echo ${id}`)];
		const parts = [...step('a'), ...step('b'), ...step('c'), { type: 'text', text: 'All done.' }];
		const message = {
			id: 'm1',
			role: 'assistant',
			parts,
			metadata: { usage: { latencyMs: 34_000 } }
		};
		const screen = render(SubagentCardHarness, { messages: [message] as never, streaming: true });
		await expect
			.element(screen.getByRole('button', { name: /Working.*Ran 3 commands/ }))
			.toBeInTheDocument();

		await screen.rerender({ streaming: false });
		const header = screen.getByRole('button', { name: /Worked for 34s.*Ran 3 commands/ });
		await expect.element(screen.getByText('echo a')).not.toBeInTheDocument();
		await header.click();
		await expect.element(screen.getByText('echo a')).toBeInTheDocument();
	});

	it('is opened down to a subagent by a jump to it', async () => {
		const screen = render(RunLog, { items });
		expect(await jumpToSubagent(screen.container, 'c3', 'none')).toBe(true);
		await expect.element(screen.getByText('Review the bar').first()).toBeInTheDocument();
	});

	it('keeps the images its steps looked at in sight while folded, each once', async () => {
		const pixel = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
		const read = (id: string) => ({
			type: 'dynamic-tool',
			toolName: 'Read',
			toolCallId: id,
			state: 'output-available',
			input: { file_path: `/shots/${id}.png` },
			output: ''
		});
		const parts = [
			{ type: 'text', text: 'Checking the first shot.' },
			read('before'),
			{ type: 'text', text: 'Now the fixed one.' },
			read('after'),
			{ type: 'text', text: 'The bar is fixed.' }
		];
		const screen = render(SubagentCardHarness, {
			messages: [{ id: 'm1', role: 'assistant', parts }] as never,
			streaming: false,
			imageSource: () => ({ url: pixel, thumbUrl: pixel })
		});
		const shots = screen.getByRole('button', { name: /^Open (before|after)\.png$/ });
		await expect.element(shots.nth(1)).toBeInTheDocument();
		expect(shots.all()).toHaveLength(2);

		await screen.getByRole('button', { name: /^Read 2 files/ }).click();
		await expect.element(screen.getByText('Now the fixed one.')).toBeInTheDocument();
		expect(shots.all()).toHaveLength(2);
	});
});
