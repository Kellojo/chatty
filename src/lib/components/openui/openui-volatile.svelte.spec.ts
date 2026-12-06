import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import OpenUIRenderer from './openui-renderer.svelte';

/** @Random and friends: fixed while the program re-evaluates, fresh on every click. */
describe('OpenUI chance and time', () => {
	const source = `root = Col([shown, roll, rolled])
$n = 0
shown = Text("Shown " + @Random(1, 1000000000, true))
roll = Button("Roll", @Set($n, @Random(1, 1000000000, true)))
rolled = Text("Rolled " + $n)`;

	it('keeps a rendered draw while $variables change, and draws anew per click', async () => {
		const screen = render(OpenUIRenderer, { source });
		const shown = screen.getByText(/^Shown \d+$/);
		await expect.element(shown).toBeInTheDocument();
		const before = shown.element().textContent;

		await screen.getByRole('button', { name: 'Roll' }).click();
		const rolled = screen.getByText(/^Rolled \d+$/);
		await expect.element(rolled).not.toHaveTextContent('Rolled 0');
		const first = rolled.element().textContent;

		await screen.getByRole('button', { name: 'Roll' }).click();
		await expect.element(rolled).not.toHaveTextContent(first ?? '');
		// The store changed twice: the rendered draw stayed put.
		expect(shown.element().textContent).toBe(before);
	});
});
