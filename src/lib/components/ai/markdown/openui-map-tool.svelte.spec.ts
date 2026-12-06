import { describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';

vi.mock('$app/state', () => ({ page: { data: {} } }));

const { default: Markdown } = await import('./markdown.svelte');

const places = [
	{
		name: 'Fábrica Coffee Roasters',
		address: 'R. das Portas de Santo Antão 136',
		rating: '4.6/5 (812 reviews)',
		coordinates: [38.7167, -9.1405]
	},
	{ name: 'Hello, Kristof', address: 'R. do Poço dos Negros 103', coordinates: [38.7101, -9.1489] }
];

/** A search_places call as the chat stores it: text for the model, the places as structuredContent. */
const placesCall = {
	type: 'dynamic-tool',
	toolName: 'search_places',
	toolCallId: 'call-places-1',
	state: 'output-available',
	input: { query: 'coffee', location: 'lisbon portugal' },
	output: {
		content: [
			{
				type: 'text',
				text: [
					'Places via Google Maps:',
					...places.map((p, i) => `[${i + 1}] ${JSON.stringify(p)}`)
				].join('\n')
			}
		],
		structuredContent: { places },
		isError: false
	}
};

const fence = '```openui\nroot = Col([Map(@Tool("search_places"), "Coffee", true)])\n```';

describe('Map(@Tool("search_places"))', () => {
	it('shows the reply’s places as numbered, routed pins', async () => {
		const screen = render(Markdown, {
			content: fence,
			toolResults: { parts: [placesCall, { type: 'text', text: fence }] },
			streaming: false
		});
		await expect.element(screen.getByText('Fábrica Coffee Roasters')).toBeInTheDocument();
		await expect.element(screen.getByText('Hello, Kristof')).toBeInTheDocument();
		expect(screen.container.textContent).toContain('2 stops');
		expect(screen.container.textContent).toContain('4.6');
		await expect
			.poll(
				() => [...screen.container.querySelectorAll('.map-widget-pin')].map((p) => p.textContent),
				{ timeout: 10000 }
			)
			.toEqual(['1', '2']);
		expect(screen.container.querySelector('path.map-widget-route')).not.toBeNull();
		expect(screen.container.textContent).not.toContain('Could not render');
		expect(screen.container.querySelector('[data-openui-issues]')).toBeNull();
	});

	it('shows the map loading while the reply streams without the result yet', async () => {
		const screen = render(Markdown, {
			content: fence,
			toolResults: { parts: [{ type: 'text', text: fence }] },
			streaming: true
		});
		await expect.element(screen.getByText('Loading map…')).toBeInTheDocument();
		expect(screen.container.textContent).not.toContain('Could not render');
	});

	it('names the missing result once the reply is complete', async () => {
		const screen = render(Markdown, {
			content: fence,
			toolResults: { parts: [{ type: 'text', text: fence }] },
			streaming: false
		});
		await expect
			.element(screen.getByText('The “search_places” tool wasn’t called in this reply.'))
			.toBeInTheDocument();
		// One error card, the program's, naming the widget: not also the widget's own.
		expect(screen.container.textContent?.split('Could not render').length).toBe(2);
	});
});
