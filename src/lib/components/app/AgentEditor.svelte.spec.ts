import { afterEach, describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import '../../../routes/layout.css';
import AgentEditor from './AgentEditor.svelte';

let shell: HTMLElement | undefined;
afterEach(() => shell?.remove());

describe('AgentEditor trigger choice', () => {
	it('never scrolls the app shell when a trigger is picked', async () => {
		// As in the app layout: a fixed-height shell that clips, and a page scrolling inside it.
		shell = document.createElement('div');
		shell.style.cssText = 'height:500px;overflow:hidden;position:relative';
		const scroller = document.createElement('div');
		scroller.style.cssText = 'height:100%;overflow-y:auto';
		const column = document.createElement('div');
		column.className = 'page-column';
		scroller.append(column);
		shell.append(scroller);
		document.body.append(shell);

		render(AgentEditor, {
			target: column,
			props: { agent: null, groups: [], mappings: [], tools: [] }
		});
		const http = column.querySelector<HTMLInputElement>('input[value="http"]')!;
		http.closest('label')!.click();
		http.focus();

		await expect.poll(() => column.textContent).toContain('POST /api/agents/');
		expect(shell.scrollTop).toBe(0);
		// Nothing hangs out of the shell, so nothing can scroll it later either.
		expect(shell.scrollHeight).toBe(shell.clientHeight);
	});
});

describe('AgentEditor alerts', () => {
	it('lets a new agent decide when to alert, and has no such choice for a persona', async () => {
		const screen = render(AgentEditor, {
			props: { agent: null, groups: [], mappings: [], tools: [] }
		});
		await expect.element(screen.getByLabelText('Alert me')).toHaveTextContent('When it matters');
		screen.container.querySelector<HTMLInputElement>('input[value="persona"]')!.click();
		await expect.element(screen.getByLabelText('Alert me')).not.toBeInTheDocument();
	});
});
