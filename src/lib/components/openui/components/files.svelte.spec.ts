import { afterEach, describe, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import OpenUIRenderer from '../openui-renderer.svelte';
import '../../../../routes/layout.css';

const NAMES = ['a.csv', 'letter.docx', 'c.md'];
const files = NAMES.map((n) => `File("${n}", "${n}")`).join(', ');

function renderAt(width: number, source: string, streaming = false) {
	vi.spyOn(window, 'fetch').mockImplementation(async () => new Response('x;y\n1;2'));
	const screen = render(OpenUIRenderer, {
		props: { source, streaming },
		context: new Map([['conversationId', 'c1']])
	});
	screen.container.style.width = `${width}px`;
	return screen;
}
const cards = (el: HTMLElement) => [...el.querySelectorAll<HTMLElement>('[data-widget-card]')];
const lines = (el: HTMLElement) =>
	cards(el).map((card) => Math.round(card.getBoundingClientRect().top));

afterEach(() => vi.restoreAllMocks());

describe('Files that follow each other', () => {
	it.each([
		['Col', `root = Col([${files}])`],
		['Row', `root = Col([Row([${files}])])`],
		['Card', `root = Col([Card([${files}], "Papers")])`],
		['@Each', `root = Col([@Each(${JSON.stringify(NAMES)}, "n", File(n, n))])`]
	])('sit side by side in a %s', async (_, source) => {
		const { container } = renderAt(640, source);
		await expect.poll(() => cards(container).length).toBe(3);
		expect(new Set(lines(container)).size).toBe(1);
		// Names have the card's whole width, below the picture.
		for (const card of cards(container)) {
			const name = card.querySelector('h3')!;
			expect(name.scrollWidth).toBeLessThanOrEqual(name.clientWidth);
			expect(getComputedStyle(card).borderLeftWidth).not.toBe('0px');
		}
	});

	it.each([
		['on a phone', 342, `root = Col([${files}])`],
		['in a Card on a phone', 342, `root = Col([Card([${files}], "Papers")])`],
		['on a computer', 640, `root = Col([${files}])`],
		['in a wide chat', 768, `root = Col([${files}])`]
	])('are tiles %s, three to a line, each opened by a click', async (_, width, source) => {
		const screen = renderAt(width, source);
		const { container } = screen;
		await expect.poll(() => cards(container).length).toBe(3);
		expect(new Set(lines(container)).size).toBe(1);
		for (const card of cards(container)) {
			expect(card.scrollWidth).toBeLessThanOrEqual(card.clientWidth + 1);
			// The whole tile is one target: no small buttons.
			const targets = [...card.querySelectorAll<HTMLElement>('a, button')].filter(
				(el) => el.offsetWidth && !el.closest('[inert]')
			);
			expect(targets.length).toBe(1);
			expect(targets[0].offsetWidth).toBe(card.clientWidth);
		}
		await expect
			.element(screen.getByRole('link', { name: 'Download letter.docx' }))
			.toHaveAttribute('download');
		await screen.getByRole('button', { name: 'Preview a.csv' }).click();
		const dialog = page.getByRole('dialog', { name: 'a.csv' });
		await expect.element(dialog.getByRole('link', { name: 'Download a.csv' })).toBeVisible();
	});

	it('keep the whole width when something is between them', async () => {
		const { container } = renderAt(
			640,
			'root = Col([File("a.csv", "a.csv"), Text("and"), File("c.md", "c.md")])'
		);
		await expect.poll(() => cards(container).length).toBe(2);
		for (const card of cards(container)) expect(card.offsetWidth).toBe(640);
	});

	it('keep the first one mounted while more stream in', async () => {
		const screen = renderAt(640, 'root = Col([a])\na = File("a.csv", "a.csv")', true);
		await expect.poll(() => cards(screen.container).length).toBe(1);
		const [first] = cards(screen.container);
		await screen.rerender({
			source: 'root = Col([a, b])\na = File("a.csv", "a.csv")\nb = File("c.md", "c.md")',
			streaming: false
		});
		await expect.poll(() => cards(screen.container).length).toBe(2);
		expect(cards(screen.container)[0]).toBe(first);
	});
});
