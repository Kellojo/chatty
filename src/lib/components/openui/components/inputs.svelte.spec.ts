import { describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import type { Store } from '@openuidev/lang-core';
import TestHost from './inputs-play/test-host.svelte';
import '../../../../routes/layout.css';

function show(source: string) {
	let store!: Store;
	const onMessage = vi.fn();
	const screen = render(TestHost, { source, onMessage, onStore: (s: Store) => (store = s) });
	return { screen, store, onMessage };
}

describe('Button', () => {
	it('never renders an empty label and never submits a form', async () => {
		const { screen, onMessage } = show('root = Button("")');
		const button = screen.getByRole('button', { name: 'OK' });
		await expect.element(button).toHaveAttribute('type', 'button');
		await button.click();
		expect(onMessage).toHaveBeenCalledExactlyOnceWith('OK');
	});
});

describe('Checkbox', () => {
	it('toggles its $variable and leaves no gap without a label', async () => {
		const { screen, store } = show(`root = Checkbox($done, "")
$done = false`);
		const box = screen.getByRole('checkbox', { name: 'Checkbox' });
		await box.click();
		expect(store.get('$done')).toBe(true);
		await expect.element(box).toBeChecked();
		expect(screen.container.querySelector('label')!.children).toHaveLength(1);
	});
});

describe('Input', () => {
	it('takes a known type and falls back to text', async () => {
		const { screen } =
			show(`root = Col([Input($a, "a", "Email", "email"), Input($b, "b", "Secret", "password")])
$a = ""
$b = ""`);
		await expect.element(screen.getByLabelText('Email')).toHaveAttribute('type', 'email');
		await expect.element(screen.getByLabelText('Secret')).toHaveAttribute('type', 'text');
	});
});

describe('Select', () => {
	it('shows a muted placeholder, then the chosen option’s label', async () => {
		const { screen, store } =
			show(`root = Select($code, [{value: "LIS", label: "Lisbon"}, "Rome"], "City")
$code = ""`);
		const trigger = screen.getByRole('combobox', { name: 'City' });
		await expect.element(trigger).toHaveTextContent('Choose…');
		expect(trigger.element().querySelector('.text-muted-foreground')).not.toBeNull();
		store.set('$code', 'LIS');
		await expect.element(trigger).toHaveTextContent('Lisbon');
	});
});

describe('Slider', () => {
	it('formats a currency unit the way the locale writes money', async () => {
		const { screen } = show(`root = Slider($bill, 10, 300, 1, "Bill (€)")
$bill = 86`);
		const expected = new Intl.NumberFormat(undefined, {
			style: 'currency',
			currency: 'EUR',
			currencyDisplay: 'narrowSymbol',
			minimumFractionDigits: 0
		}).format(86);
		await expect.element(screen.getByRole('slider')).toHaveAttribute('aria-valuetext', expected);
	});
});
