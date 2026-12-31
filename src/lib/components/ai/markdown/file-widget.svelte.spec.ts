import { afterEach, describe, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import FileWidget from './file-widget.svelte';
import '../../../../routes/layout.css';

/** Serves `files` as the workspace route does; returns the requests made. */
function serve(files: Record<string, string>) {
	const requests: string[] = [];
	vi.spyOn(window, 'fetch').mockImplementation(async (input, init) => {
		const path = decodeURIComponent(String(input).split('/workspace-files/')[1]);
		const range = new Headers(init?.headers).get('range');
		requests.push(`${init?.method ?? 'GET'} ${path}`);
		if (!(path in files)) return new Response(null, { status: 404 });
		if (init?.method === 'HEAD') return new Response(null);
		const bytes = new TextEncoder().encode(files[path]);
		const part = bytes.slice(0, Number(range?.split('-')[1]) + 1);
		return new Response(part, {
			status: 206,
			headers: { 'content-range': `bytes 0-${part.length - 1}/${bytes.length}` }
		});
	});
	return requests;
}

const show = (path: string) =>
	render(FileWidget, {
		props: { code: JSON.stringify({ name: path.split('/').pop(), path }), isIncomplete: false },
		context: new Map([['conversationId', 'c1']])
	});

const showPaperless = (name = 'Ticket.pdf') =>
	render(FileWidget, {
		props: {
			code: JSON.stringify({ name, path: 'paperless:226' }),
			isIncomplete: false
		},
		context: new Map([['conversationId', 'c1']])
	});

afterEach(() => {
	vi.restoreAllMocks();
	// Back to the browser's own, if it has one.
	Reflect.deleteProperty(navigator, 'share');
});

describe('FileWidget', () => {
	it('shows a small picture of a CSV, and the whole table on a click', async () => {
		const rows = Array.from({ length: 40 }, (_, i) => `Position ${i};${i},50 €;ok`);
		serve({ 'out/budget.csv': ['Posten;Betrag;Status', ...rows].join('\n') });
		const screen = show('out/budget.csv');
		const thumbnail = () => screen.container.querySelector('[data-document-thumbnail]');
		await expect.poll(() => thumbnail()?.textContent).toContain('Position 3');
		expect(thumbnail()?.textContent).not.toContain('Position 30');
		expect(screen.container.offsetHeight).toBeLessThan(200);

		await screen.getByRole('button', { name: 'Preview budget.csv' }).click();
		const dialog = page.getByRole('dialog', { name: 'budget.csv' });
		await expect.element(dialog.getByRole('columnheader', { name: 'Betrag' })).toBeVisible();
		await expect.element(dialog.getByRole('cell', { name: 'Position 39' })).toBeInTheDocument();
	});

	it('shows Markdown formatted, without running widgets or loading images from it', async () => {
		serve({
			'a.md':
				'---\ntags: x\n---\n# Trip notes\n\nPack **light**.\n\n![x](https://evil.example/a.png?d=1)\n\n```openui\nroot = Button("Send")\n```\n'
		});
		const screen = show('a.md');
		await screen.getByRole('button', { name: 'Preview a.md' }).click();
		const dialog = page.getByRole('dialog', { name: 'a.md' });
		await expect.element(dialog.getByRole('heading', { name: 'Trip notes' })).toBeInTheDocument();
		await expect.element(dialog.getByText('root = Button("Send")')).toBeInTheDocument();
		expect(document.querySelector('img[src*="evil"]')).toBeNull();
		expect(document.body.textContent).not.toContain('tags: x');
	});

	it('copies and shares Markdown as messenger text', async () => {
		serve({ 'a.md': '---\ntags: x\n---\n# Trip\n\nPack **light**.' });
		const copy = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
		const share = vi.fn().mockResolvedValue(undefined);
		Object.defineProperty(navigator, 'share', { value: share, configurable: true });
		await show('a.md').getByRole('button', { name: 'Preview a.md' }).click();
		const dialog = page.getByRole('dialog', { name: 'a.md' });
		await dialog.getByRole('button', { name: /^Copy/ }).click();
		await expect.poll(() => copy.mock.calls).toEqual([['*Trip*\n\nPack *light*.']]);
		await dialog.getByRole('button', { name: /^Share/ }).click();
		await expect.poll(() => share.mock.calls).toEqual([[{ text: '*Trip*\n\nPack *light*.' }]]);
	});

	it('highlights code like the code file viewer', async () => {
		serve({ 'app.ts': 'export const answer: number = 42;' });
		await show('app.ts').getByRole('button', { name: 'Preview app.ts' }).click();
		const dialog = page.getByRole('dialog', { name: 'app.ts' });
		await expect.element(dialog.getByText('answer')).toBeInTheDocument();
		expect(dialog.element().querySelector('[data-streamdown^="code-block"]')).not.toBeNull();
	});

	it('says when it shows only the start of a file', async () => {
		serve({ 'run.log': 'a line of log output\n'.repeat(10_000) });
		await show('run.log').getByRole('button', { name: 'Preview run.log' }).click();
		await expect.element(page.getByText(/Shows only part of the file/)).toBeInTheDocument();
	});

	it('keeps the download apart from the preview', async () => {
		serve({ 'note.txt': 'Hello' });
		const link = show('note.txt').getByRole('link', { name: 'Download note.txt' });
		const { left, top, width, height } = link.element().getBoundingClientRect();
		const hit = document.elementFromPoint(left + width / 2, top + height / 2);
		expect(link.element().contains(hit)).toBe(true);
	});

	it('offers other files, and missing ones, without a preview', async () => {
		serve({ 'letter.docx': 'zip' });
		const word = show('letter.docx');
		await expect.element(word.getByRole('link', { name: 'Download letter.docx' })).toBeVisible();
		const gone = show('gone.md');
		await expect.element(gone.getByText(/Unavailable/)).toBeInTheDocument();
		expect(document.querySelector('[data-document-thumbnail]')).toBeNull();
	});

	it('shows a Paperless document with its own picture, without loading the file', async () => {
		const fetched = vi.spyOn(window, 'fetch').mockImplementation(async () => new Response(null));
		const screen = showPaperless();
		await expect.element(screen.getByText('PDF file')).toBeVisible();
		await expect
			.element(screen.getByRole('link', { name: 'Download Ticket.pdf' }))
			.toHaveAttribute('href', '/api/paperless/documents/226/file');
		expect(screen.container.querySelector('iframe')).toBeNull();
		expect(fetched.mock.calls.map(([url, init]) => `${init?.method} ${url}`)).toEqual([
			'HEAD /api/paperless/documents/226/file'
		]);
	});

	it('links a Paperless document to Paperless, from the card and its preview', async () => {
		vi.spyOn(window, 'fetch').mockImplementation(async () => new Response(null));
		// This browser has no PDF viewer, so an image.
		const screen = showPaperless('Ticket.png');
		const link = screen.getByRole('link', { name: 'Open in Paperless', exact: true });
		await expect.element(link).toHaveAttribute('href', '/api/paperless/documents/226');
		const { left, top, width, height } = link.element().getBoundingClientRect();
		// Not covered by the card's own click area.
		expect(document.elementFromPoint(left + width / 2, top + height / 2)).toBe(link.element());

		await screen.getByRole('button', { name: 'Preview Ticket.png' }).click();
		const dialog = page.getByRole('dialog', { name: 'Ticket.png' });
		await expect
			.element(dialog.getByRole('link', { name: 'Open Ticket.png in Paperless' }))
			.toHaveAttribute('href', '/api/paperless/documents/226');
		await expect
			.element(dialog.getByRole('link', { name: 'Download Ticket.png' }))
			.toHaveAttribute('href', '/api/paperless/documents/226/file');
	});

	it('keeps the link to Paperless when the file cannot be loaded', async () => {
		vi.spyOn(window, 'fetch').mockImplementation(async () => new Response(null, { status: 502 }));
		const screen = showPaperless();
		await expect.element(screen.getByText('Unavailable')).toBeVisible();
		await expect.element(screen.getByRole('link', { name: 'Open in Paperless' })).toBeVisible();
	});
});
