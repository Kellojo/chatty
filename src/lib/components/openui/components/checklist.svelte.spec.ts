import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import OpenUIRenderer from '../openui-renderer.svelte';
import '../../../../routes/layout.css';

const program = (items: string[]) =>
	`root = Col([Checklist([${items.map((i) => JSON.stringify(i)).join(', ')}], "Packing")])`;

describe('Checklist', () => {
	it('ticks items and counts them in the header', async () => {
		const screen = render(OpenUIRenderer, {
			source: program(['Passport', 'Charger', 'Rain jacket'])
		});
		const list = screen.getByRole('region', { name: 'Packing' });
		await expect.element(list).toBeInTheDocument();
		const count = list.getByLabelText('0 of 3 done');
		await expect.element(count).toHaveTextContent('0/3');

		const charger = list.getByRole('checkbox', { name: 'Charger' });
		await charger.click();
		await expect.element(charger).toBeChecked();
		await list.getByText('Passport').click(); // the label ticks it too
		await expect.element(list.getByLabelText('2 of 3 done')).toHaveTextContent('2/3');
		expect(getComputedStyle(list.getByText('Charger').element()).textDecorationLine).toBe(
			'line-through'
		);

		await charger.click();
		await expect.element(charger).not.toBeChecked();
		await expect.element(list.getByLabelText('1 of 3 done')).toBeInTheDocument();
	});

	it('keeps ticks while more items stream in', async () => {
		const screen = render(OpenUIRenderer, { source: program(['Boil water']), streaming: true });
		const first = screen.getByRole('checkbox', { name: 'Boil water' });
		await first.click();
		await expect.element(first).toBeChecked();

		await screen.rerender({ source: program(['Boil water', 'Add pasta']), streaming: true });
		await screen.rerender({ source: program(['Boil water', 'Add pasta', 'Drain']) });
		await expect.element(screen.getByRole('checkbox', { name: 'Drain' })).toBeInTheDocument();
		await expect.element(screen.getByRole('checkbox', { name: 'Boil water' })).toBeChecked();
		await expect.element(screen.getByRole('checkbox', { name: 'Add pasta' })).not.toBeChecked();
		await expect.element(screen.getByText('1/3')).toBeInTheDocument();
	});
});
