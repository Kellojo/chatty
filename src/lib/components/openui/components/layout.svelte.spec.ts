import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import OpenUIRenderer from '../openui-renderer.svelte';
import '../../../../routes/layout.css';

/** Renders a program in a container of the given width (the chat column). */
function renderAt(width: number, source: string) {
	const screen = render(OpenUIRenderer, { source });
	screen.container.style.width = `${width}px`;
	return screen;
}

function cards(container: HTMLElement): HTMLElement[] {
	return [...container.querySelectorAll<HTMLElement>('[data-openui-card]')];
}

describe('OpenUI Button variants', () => {
	it('styles a bare Button like any Button of its variant', async () => {
		const screen = renderAt(
			600,
			'root = Col([Row([Button("Plan Porto"), Button("Cheaper", null), Button("Go", @ToAssistant("go"), "default")]), Button("Soft", null, "secondary")])'
		);
		await expect.element(screen.getByRole('button', { name: 'Soft' })).toBeInTheDocument();
		const [bare, nullAction, withAction, soft] = ['Plan Porto', 'Cheaper', 'Go', 'Soft'].map(
			(name) => screen.getByRole('button', { name }).element() as HTMLElement
		);
		// No variant means the filled default, whether or not the Button has an action.
		for (const button of [bare, nullAction, withAction]) {
			expect(button.dataset.variant).toBe('default');
			expect(button.className).toBe(withAction.className);
		}
		expect(soft.dataset.variant).toBe('secondary');
		// Filled and soft stay distinct in both themes.
		const root = document.documentElement;
		for (const dark of [false, true]) {
			root.classList.toggle('dark', dark);
			expect(getComputedStyle(soft).backgroundColor).not.toBe(
				getComputedStyle(bare).backgroundColor
			);
		}
		root.classList.remove('dark');
	});
});

describe('OpenUI Card', () => {
	it('wraps a long title and subtitle inside a phone-width card', async () => {
		const long = 'Supercalifragilisticexpialidociouslylongplacenamewithoutanyspaces';
		const screen = renderAt(
			358, // a 390px phone minus the chat's gutters
			`root = Col([Card([Text("Body")], "${long} and a few more words", "${long} subtitle")])`
		);
		await expect.element(screen.getByText('Body')).toBeInTheDocument();
		const [card] = cards(screen.container);
		const title = card.querySelector('h3')!;
		const subtitle = card.querySelector('header p')!;
		expect(card.scrollWidth).toBeLessThanOrEqual(card.clientWidth);
		for (const el of [title, subtitle]) {
			expect(el.scrollWidth).toBeLessThanOrEqual(el.clientWidth);
			expect(el.textContent).toContain(long); // wrapped, never truncated
			expect(getComputedStyle(el).textOverflow).not.toBe('ellipsis');
		}
		expect(title.getBoundingClientRect().height).toBeGreaterThan(30); // more than one line
	});
});

describe('OpenUI Grid', () => {
	it('gives the Cards of a row equal heights with content flowing from the top', async () => {
		const screen = renderAt(
			800,
			`root = Col([grid])
grid = Grid([a, b, c], 3)
a = Card([Text("2h by train"), Row([Badge("Beaches"), Badge("€90/day")]), Text("Cliffs, seafood and the old town.")], "Lagos")
b = Card([Text("3h by car"), Text("Wine cellars along the river, tiled facades and long evening walks by the water.")], "Porto")
c = Card([Text("1h"), Text("Short.")], "Sintra")`
		);
		await expect.element(screen.getByText('Short.')).toBeInTheDocument();
		const [a, b, c] = cards(screen.container);
		const heights = [a, b, c].map((card) => card.getBoundingClientRect().height);
		expect(new Set(heights.map(Math.round)).size).toBe(1);
		expect(a.getBoundingClientRect().top).toBe(c.getBoundingClientRect().top);

		// In the shortest card, each block follows the one above it by the card's gap.
		const header = c.querySelector('header')!.getBoundingClientRect();
		const [first, second] = [...c.querySelectorAll(':scope > p')].map((p) =>
			p.getBoundingClientRect()
		);
		expect(Math.round(first.top - header.bottom)).toBe(12);
		expect(Math.round(second.top - first.bottom)).toBe(12);
	});
});

describe('OpenUI Stats on a phone', () => {
	const columnsOf = (els: HTMLElement[]) =>
		new Set(els.map((el) => Math.round(el.getBoundingClientRect().left))).size;

	it('keeps a Grid of Stats two-up while a Grid of Cards stacks', async () => {
		const screen = renderAt(
			358,
			`root = Col([stats, places])
stats = Grid([Stat("Rain", "20%"), Stat("Wind", "12 km/h"), Stat("UV", 3), Stat("Humidity", "60%")], 4)
places = Grid([Card([Text("A")], "Lagos"), Card([Text("B")], "Porto")], 2)`
		);
		await expect.element(screen.getByText('Humidity')).toBeInTheDocument();
		const stats = [...screen.container.querySelectorAll<HTMLElement>('[data-openui-stat]')];
		expect(columnsOf(stats)).toBe(2);
		expect(columnsOf(cards(screen.container))).toBe(1);
		for (const stat of stats) expect(stat.scrollWidth).toBeLessThanOrEqual(stat.clientWidth);
	});

	it('lets the Stats of a Row share each line, two to a line', async () => {
		const screen = renderAt(
			358,
			'root = Col([Row([Stat("Rain", "20%"), Stat("Wind", "12 km/h"), Stat("UV", 3), Stat("Humidity", "60%")])])'
		);
		await expect.element(screen.getByText('Humidity')).toBeInTheDocument();
		const stats = [...screen.container.querySelectorAll<HTMLElement>('[data-openui-stat]')];
		expect(columnsOf(stats)).toBe(2);
		const [first, second] = stats.map((s) => s.getBoundingClientRect());
		expect(Math.round(first.width)).toBe(Math.round(second.width));
		expect(first.width + second.width).toBeGreaterThan(358 - 24);
	});
});
