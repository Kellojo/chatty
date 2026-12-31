import { render } from 'svelte/server';
import { expect, it, vi } from 'vitest';
import FileWidget from './file-widget.svelte';

// Its stylesheets can't be imported by Node, and nothing is loaded yet on the server.
vi.mock('./markdown.svelte', () => ({ default: () => {} }));

// Replies are rendered on the server first, where there is no browser to ask about PDFs.
it.each(['invoice.pdf', 'notes.md', 'photo.png', 'letter.docx'])(
	'renders %s on the server',
	(name) => {
		const { body } = render(FileWidget, {
			props: { code: JSON.stringify({ name, path: name }), isIncomplete: false },
			context: new Map([['conversationId', 'c1']])
		});
		expect(body).toContain(name);
		// Inline handlers are blocked by the CSP.
		expect(body).not.toMatch(/\son(error|load)=/);
	}
);
