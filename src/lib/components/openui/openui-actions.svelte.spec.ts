import { afterEach, describe, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import OpenUIRenderer from './openui-renderer.svelte';

/**
 * Model output drives Links, Buttons and their actions: nothing may run
 * without a click, and links only open through the link-safety dialog.
 */
describe('OpenUI actions and links', () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	const spyOpen = () => vi.spyOn(window, 'open').mockReturnValue(null);
	const dialog = () => page.getByRole('dialog');

	it('opens a Link only after the user confirms its host', async () => {
		const open = spyOpen();
		const screen = render(OpenUIRenderer, {
			source: 'root = Col([Link("Docs", "https://docs.example.com/guide")])'
		});
		await screen.getByRole('button', { name: 'Docs' }).click();
		await expect.element(dialog()).toBeInTheDocument();
		await expect.element(dialog().getByText('docs.example.com', { exact: true })).toBeVisible();
		expect(open).not.toHaveBeenCalled();

		await dialog().getByRole('button', { name: 'Open link' }).click();
		expect(open).toHaveBeenCalledWith(
			'https://docs.example.com/guide',
			'_blank',
			'noopener,noreferrer'
		);
	});

	it('shows a javascript: Link as plain text', async () => {
		const open = spyOpen();
		const screen = render(OpenUIRenderer, {
			source: 'root = Col([Link("Click me", "javascript:alert(1)")])'
		});
		await expect.element(screen.getByText('Click me')).toBeInTheDocument();
		expect(screen.container.querySelector('button, a')).toBeNull();
		expect(open).not.toHaveBeenCalled();
	});

	it.each(['javascript:alert(1)', ' JAVASCRIPT:alert(1)', 'data:text/html,<b>x</b>'])(
		'ignores @OpenUrl(%j) on click',
		async (url) => {
			const open = spyOpen();
			const screen = render(OpenUIRenderer, {
				source: `root = Col([Button("Go", @OpenUrl(${JSON.stringify(url)}))])`
			});
			await screen.getByRole('button', { name: 'Go' }).click();
			await expect.element(dialog()).not.toBeInTheDocument();
			expect(open).not.toHaveBeenCalled();
		}
	);

	it('runs @OpenUrl through the dialog', async () => {
		const open = spyOpen();
		const screen = render(OpenUIRenderer, {
			source: 'root = Col([Button("Go", @OpenUrl("https://example.com/x"))])'
		});
		await screen.getByRole('button', { name: 'Go' }).click();
		await expect.element(dialog().getByText('example.com', { exact: true })).toBeVisible();
		expect(open).not.toHaveBeenCalled();
	});

	it('fires nothing while rendering or streaming', async () => {
		const open = spyOpen();
		const onAssistantMessage = vi.fn();
		// Actions outside a Button, bound to names, and in every Button: none may run by itself.
		const source = `root = Col([Text(go), Badge(@ToAssistant("auto")), go2, Button("Send", go), Button("Bare")])
go = Action([@OpenUrl("https://example.com"), @ToAssistant("sent")])
go2 = Text(@OpenUrl("https://example.com"))`;
		const screen = render(OpenUIRenderer, { source, streaming: true, onAssistantMessage });
		const send = screen.getByRole('button', { name: 'Send' });
		await expect.element(send).toBeDisabled();
		await expect.element(screen.getByRole('button', { name: 'Bare' })).toBeDisabled();

		await screen.rerender({ source, streaming: false, onAssistantMessage });
		await expect.element(send).toBeEnabled();
		expect(onAssistantMessage).not.toHaveBeenCalled();
		expect(open).not.toHaveBeenCalled();
		await expect.element(dialog()).not.toBeInTheDocument();
	});

	it('sends @ToAssistant only on click', async () => {
		const onAssistantMessage = vi.fn();
		const screen = render(OpenUIRenderer, {
			source: 'root = Col([Button("Explain", @ToAssistant("Explain the chart"))])',
			onAssistantMessage
		});
		const button = screen.getByRole('button', { name: 'Explain' });
		await expect.element(button).toBeEnabled();
		expect(onAssistantMessage).not.toHaveBeenCalled();
		await button.click();
		expect(onAssistantMessage).toHaveBeenCalledExactlyOnceWith('Explain the chart');
	});
});
