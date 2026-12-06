import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import Markdown from './markdown.svelte';

describe('OpenUI fences in Markdown', () => {
	it('shows a fence that holds no program as a plain code block', async () => {
		const screen = render(Markdown, {
			content: '```openui\nSorry, I can’t build that UI.\n```',
			streaming: false
		});
		await expect
			.poll(() => screen.container.querySelector('[data-streamdown="code-block"]'))
			.not.toBeNull();
		const block = screen.container.querySelector('[data-streamdown="code-block"]')!;
		expect(block.getAttribute('data-language')).toBe('openui');
		expect(block.textContent).toContain('Sorry, I can’t build that UI.');
		await expect
			.element(screen.getByText('Couldn’t display this as UI — showing the source'))
			.toBeInTheDocument();
		expect(screen.container.querySelector('[data-openui-error]')).toBeNull();
	});

	it('still renders a program as UI', async () => {
		const screen = render(Markdown, {
			content: '```openui\nroot = Col([Stat("Users", 42)])\n```',
			streaming: false
		});
		await expect.element(screen.getByText('Users')).toBeInTheDocument();
		expect(screen.container.querySelector('[data-streamdown="code-block"]')).toBeNull();
		expect(screen.container.querySelector('[data-openui-fallback]')).toBeNull();
	});
});
