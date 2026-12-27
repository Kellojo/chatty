import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { buildLiveActivity } from '$lib/dev/design-playground.js';
import { setToolImageSource } from '$lib/components/ai/tool-call-card/tool-output-context.js';
import ActivityGroup from './ActivityGroup.svelte';

const items = buildLiveActivity().map((part, index) => ({ part: part as never, index }));

const pixel = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

describe('ActivityGroup', () => {
	it('shows the images its steps opened, where they can be loaded', async () => {
		const read = (id: string, path: string, state = 'output-available') => ({
			type: 'dynamic-tool',
			toolName: 'Read',
			toolCallId: id,
			state,
			input: { file_path: path }
		});
		const reads = [
			read('a', '/s/open.jpg'),
			read('b', '/s/notes.md'),
			read('c', '/s/gone.png'),
			read('d', '/s/soon.png', 'input-available')
		].map((part, index) => ({ part: part as never, index }));
		const { container } = render(
			((...args: [never, never]) => {
				setToolImageSource((id) => (id === 'c' ? null : { url: pixel, thumbUrl: pixel }));
				return (ActivityGroup as unknown as (...args: unknown[]) => unknown)(...args);
			}) as unknown as typeof ActivityGroup,
			{ items: reads }
		);
		const labels = [...container.querySelectorAll('[aria-label^="Open "]')].map((el) =>
			el.getAttribute('aria-label')
		);
		expect(labels).toEqual(['Open open.jpg']);
	});

	it('shows only the latest steps while live, with the rest one click away', async () => {
		const screen = render(ActivityGroup, { items, live: true, active: true });
		await expect.element(screen.getByText('Show 3 earlier steps')).toBeInTheDocument();
		await expect.element(screen.getByText('pnpm test:unit -- --run')).toBeInTheDocument();
		await expect.element(screen.getByText('git status --short')).not.toBeInTheDocument();

		await screen.getByText('Show 3 earlier steps').click();
		await expect.element(screen.getByText('git status --short')).toBeInTheDocument();
	});

	it('collapses a finished run into one summary row', async () => {
		const screen = render(ActivityGroup, { items, live: false, active: false });
		const header = screen.getByRole('button', {
			name: /^Edited a file, ran 4 commands and 2 more, 7 steps/
		});
		await expect.element(header).toHaveAttribute('aria-expanded', 'false');
		await expect.element(screen.getByText('git status --short')).not.toBeInTheDocument();

		await header.click();
		await expect.element(screen.getByText('git status --short')).toBeInTheDocument();
		// The unfinished last call of a stopped run is marked, not left spinning.
		await expect.element(screen.getByText('Stopped')).toBeInTheDocument();
	});

	it('times a live thought and labels a finished one with its duration', async () => {
		const tool = items[1];
		const thought = (text: string, t3?: { startedAt: number; completedAt: number }) =>
			({ type: 'reasoning', text, ...(t3 ? { providerMetadata: { t3 } } : {}) }) as never;
		const liveItems = [
			{ part: thought('Planning', { startedAt: 0, completedAt: 12_000 }), index: 0 },
			tool,
			{ part: thought('Still deciding'), index: 5 }
		];
		const screen = render(ActivityGroup, { items: liveItems, live: true, active: true });
		await expect.element(screen.getByText('Thought for 12s')).toBeInTheDocument();
		await expect.element(screen.getByText('Thinking', { exact: true })).toBeInTheDocument();
		// The animated timer's plain-text copy (its rolling digits live in a shadow root).
		await expect.element(screen.getByText(/^\d+s$/)).toBeInTheDocument();
	});

	it('grows a new live step in, but shows a finished run at once', async () => {
		const moving = (el: Element) =>
			el.getAnimations({ subtree: true }).filter((a) => a.effect?.getTiming().duration === 240);

		const live = render(ActivityGroup, { items: items.slice(0, 2), live: true, active: true });
		expect(moving(live.container)).toHaveLength(0);
		await live.rerender({ items: items.slice(0, 3) });
		await expect.poll(() => moving(live.container).length, { interval: 10 }).toBeGreaterThan(0);

		const done = render(ActivityGroup, { items: items.slice(0, 2) });
		await done.rerender({ items: items.slice(0, 3) });
		// By now a transition would have started.
		await new Promise((resolve) => setTimeout(resolve, 50));
		expect(moving(done.container)).toHaveLength(0);
	});
});
