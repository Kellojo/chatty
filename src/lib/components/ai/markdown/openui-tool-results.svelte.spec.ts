import { flushSync } from 'svelte';
import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import Markdown from './markdown.svelte';

/** A get_weather call for Lisbon with a 5-day forecast, as the chat stores it. */
const weatherCall = {
	type: 'dynamic-tool',
	toolName: 'get_weather',
	toolCallId: 'call-weather-1',
	state: 'output-available',
	input: { location: 'Lisbon', days: 5 },
	output: {
		content: [
			{
				type: 'text',
				text: JSON.stringify({
					location: {
						name: 'Lisbon',
						country: 'Portugal',
						admin1: 'Lisbon',
						timezone: 'Europe/Lisbon'
					},
					current: {
						temp: 16.4,
						feels: 15.1,
						humidity: 72,
						precip: 0,
						wind: 14.2,
						windDir: 320,
						code: 2,
						isDay: true
					},
					units: { temp: '°C', wind: 'km/h', precip: 'mm' },
					daily: [
						['2026-12-05', 2, 11.2, 17.1, 0, 5, 18.4],
						['2026-12-06', 61, 12.0, 16.3, 4.2, 80, 25.1],
						['2026-12-07', 3, 10.8, 15.9, 0.3, 30, 16.0],
						['2026-12-08', 0, 9.5, 17.8, 0, 0, 12.2],
						['2026-12-09', 80, 11.1, 15.2, 6.1, 90, 30.4]
					].map(([date, code, tmin, tmax, precipSum, precipProb, windMax]) => ({
						date,
						code,
						tmin,
						tmax,
						precipSum,
						precipProb,
						windMax
					}))
				})
			}
		],
		isError: false
	}
};

const fence = '```openui\nroot = Col([Weather(@Tool("get_weather"))])\n```';

describe('OpenUI @Tool references', () => {
	it('fills a Weather card in from the reply’s get_weather result', async () => {
		const screen = render(Markdown, {
			content: `Here's the forecast:\n\n${fence}`,
			toolResults: { parts: [weatherCall, { type: 'text', text: fence }] },
			streaming: false
		});
		await expect.element(screen.getByText('Lisbon').first()).toBeInTheDocument();
		await expect.element(screen.getByRole('list', { name: 'Daily forecast' })).toBeInTheDocument();
		expect(
			screen.getByRole('list', { name: 'Daily forecast' }).element().querySelectorAll('li')
		).toHaveLength(5);
		expect(screen.container.textContent).not.toContain('Could not render');
		expect(screen.container.querySelector('[data-openui-issues]')).toBeNull();
	});

	it('shows the card loading while the reply streams without the result yet', async () => {
		const screen = render(Markdown, {
			content: fence,
			toolResults: { parts: [{ type: 'text', text: fence }] },
			streaming: true
		});
		await expect.element(screen.getByText('Loading weather…')).toBeInTheDocument();
		expect(screen.container.textContent).not.toContain('Could not render');
		expect(screen.container.querySelector('[data-openui-issues]')).toBeNull();
	});

	it('names the missing result once the reply is complete, in one message', async () => {
		const screen = render(Markdown, {
			content: fence,
			toolResults: { parts: [{ type: 'text', text: fence }] },
			streaming: false
		});
		await expect
			.element(screen.getByText('The “get_weather” tool wasn’t called in this reply.'))
			.toBeInTheDocument();
		expect(screen.container.querySelector('[data-openui-error]')).not.toBeNull();
		expect(screen.container.textContent).not.toContain('@Tool threw');
		// One error card, the program's, naming the widget: not also the widget's own.
		expect(screen.container.textContent?.split('Could not render').length).toBe(2);
	});

	it('leads the warning row with the missing result’s cause', async () => {
		const withTitle =
			'```openui\nroot = Col([Title("Forecast"), Weather(@Tool("get_weather"))])\n```';
		const screen = render(Markdown, {
			content: withTitle,
			toolResults: { parts: [{ type: 'text', text: withTitle }] },
			streaming: false
		});
		await expect.element(screen.getByRole('heading', { name: 'Forecast' })).toBeInTheDocument();
		const summary = screen.container.querySelector('[data-openui-issues] summary');
		expect(summary?.textContent?.trim()).toBe('The “get_weather” tool wasn’t called in this reply');
		expect(screen.container.textContent).not.toContain('Could not render');
	});

	it('renders a pending card once its result arrives in the reply’s parts', async () => {
		const scope = $state<{ parts: unknown[] }>({ parts: [{ type: 'text', text: fence }] });
		const screen = render(Markdown, { content: fence, toolResults: scope, streaming: true });
		await expect.element(screen.getByText('Loading weather…')).toBeInTheDocument();
		// The parts grow in place, as the chat's do: no new scope, no store change.
		scope.parts.unshift(weatherCall);
		flushSync();
		await expect.element(screen.getByRole('list', { name: 'Daily forecast' })).toBeInTheDocument();
		expect(screen.container.textContent).not.toContain('Loading weather…');
		expect(screen.container.querySelector('[data-openui-issues]')).toBeNull();
	});

	it('names the missing result when the reply finishes without it', async () => {
		const screen = render(Markdown, {
			content: fence,
			toolResults: { parts: [{ type: 'text', text: fence }] },
			streaming: true
		});
		await expect.element(screen.getByText('Loading weather…')).toBeInTheDocument();
		await screen.rerender({ streaming: false });
		await expect
			.element(screen.getByText('The “get_weather” tool wasn’t called in this reply.'))
			.toBeInTheDocument();
		expect(screen.container.textContent).not.toContain('Loading weather…');
		// One error card, the program's, naming the widget: not also the widget's own.
		expect(screen.container.textContent?.split('Could not render').length).toBe(2);
	});

	it('collects the reply’s memory writes into a bare Memory()', async () => {
		const write = (toolName: string, item: Record<string, unknown>) => ({
			type: 'dynamic-tool',
			toolName,
			toolCallId: `call-${toolName}`,
			state: 'output-available',
			input: {},
			output: {
				content: [
					{ type: 'text', text: `${item.action} ${item.path}` },
					{ type: 'text', text: JSON.stringify(item) }
				]
			}
		});
		const memoryFence = '```openui\nroot = Col([Memory()])\n```';
		const screen = render(Markdown, {
			content: memoryFence,
			toolResults: {
				parts: [
					write('create_concept', {
						action: 'created',
						path: 'people/ana.md',
						scope: 'personal',
						title: 'Ana'
					}),
					write('update_concept', {
						action: 'updated',
						path: 'food/diet.md',
						scope: 'personal',
						title: 'Diet'
					})
				]
			},
			streaming: false
		});
		await expect.element(screen.getByText('Ana')).toBeInTheDocument();
		await expect.element(screen.getByText('Diet')).toBeInTheDocument();
		expect(screen.container.textContent).not.toContain('Could not render');
	});
});

describe('OpenUI widgets while the reply streams', () => {
	/** Streams `text` into the reply in word-sized chunks, calling `check` after each one. */
	async function stream(
		text: string,
		parts: unknown[],
		check: (container: HTMLElement, sent: string) => void
	) {
		const screen = render(Markdown, { content: '', toolResults: { parts }, streaming: true });
		let sent = '';
		for (const chunk of text.match(/\s*\S{1,4}|\s+/g) ?? []) {
			sent += chunk;
			await screen.rerender({ content: sent });
			flushSync();
			check(screen.container, sent);
		}
		return screen;
	}

	it('keeps a finished Weather card ready while later statements stream', async () => {
		const program = [
			'```openui',
			'root = Col([Weather(@Tool("get_weather")), pack, ask])',
			'pack = Checklist(["Light rain jacket", "Two warm layers", "Shoes with grip"], "Packing list")',
			'ask = Row([Button("Rainy-day itinerary"), Button("Best pastel de nata", null, "secondary")])',
			'```',
			'',
			'Enjoy!'
		].join('\n');
		let ready = false;
		const regressions: string[] = [];
		await stream(program, [weatherCall], (container, sent) => {
			const now = container.querySelector('[aria-label="Daily forecast"]') !== null;
			if (ready && !now) regressions.push(sent.slice(-40));
			ready ||= now;
		});
		expect(ready).toBe(true);
		expect(regressions).toEqual([]);
	});

	it('doesn’t mount a widget again when a statement before it gets written', async () => {
		const program = [
			'```openui',
			'root = Col([intro, Memory([{action: "created", path: "trips/lisbon.md", title: "Lisbon trip"}])])',
			'intro = Text("Saved the trip so I remember it next time.")',
			'```'
		].join('\n');
		let card: Element | null = null;
		const remounts: string[] = [];
		const screen = await stream(program, [], (container, sent) => {
			if (card && !card.isConnected) remounts.push(sent.slice(-40));
			card = container.querySelector('[data-widget-card]:not([aria-busy])') ?? card;
		});
		expect(card).not.toBeNull();
		expect(remounts).toEqual([]);
		await expect
			.element(screen.getByText('Saved the trip so I remember it next time.'))
			.toBeInTheDocument();
	});
});
