import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { page } from 'vitest/browser';
import LinksWidget from './links-widget.svelte';
import { indexSources } from '$lib/source-cards.js';

const payload = JSON.stringify({
	links: [
		{
			url: 'https://developer.mozilla.org/en-US/docs/Web/CSS',
			title: 'CSS container queries - CSS: Cascading Style Sheets | MDN',
			site: 'MDN Web Docs',
			description: 'Cascading Style Sheets is a stylesheet language.',
			favicon: 'data:image/png;base64,AAAA'
		},
		{ url: 'https://www.example.com/post', title: 'Example post' },
		{ url: 'https://www.example.com/post', title: 'Duplicate, dropped' },
		{ url: 'javascript:alert(1)', title: 'Unsafe, dropped' }
	]
});

afterEach(() => {
	vi.unstubAllGlobals();
});

describe('LinksWidget', () => {
	it('shows a row skeleton while the fence is incomplete', async () => {
		const screen = render(LinksWidget, {
			code: '{"links":[{"url":"https://a.dev"},{"url":"https://',
			isIncomplete: true
		});
		await expect.element(screen.getByText('Gathering sources…')).toBeInTheDocument();
		await expect.element(screen.getByRole('status')).toHaveAttribute('aria-busy', 'true');
	});

	it('shows the error state for invalid JSON or no usable links', async () => {
		const bad = render(LinksWidget, { code: '{"links": [', isIncomplete: false });
		await expect.element(bad.getByText('Could not render sources')).toBeInTheDocument();
		const unsafe = render(LinksWidget, {
			code: '{"links":[{"url":"javascript:alert(1)","title":"x"}]}',
			isIncomplete: false
		});
		await expect.element(unsafe.getByText('Could not render sources').first()).toBeInTheDocument();
	});

	it('renders a numbered sources line, drops duplicates and unsafe URLs, and degrades missing fields', async () => {
		const screen = render(LinksWidget, { code: payload, isIncomplete: false });
		await expect.element(screen.getByRole('region', { name: 'Sources' })).toBeInTheDocument();
		const links = screen.getByRole('link');
		expect(links.elements()).toHaveLength(2);
		// Site suffix and section crumb are stripped from the title; number, title, site and summary are announced.
		const mdn = screen.getByRole('link', {
			name: '1. CSS container queries, MDN Web Docs (developer.mozilla.org)'
		});
		await expect
			.element(mdn)
			.toHaveAttribute('href', 'https://developer.mozilla.org/en-US/docs/Web/CSS');
		await expect.element(mdn).toHaveAttribute('rel', 'noopener noreferrer');
		await expect
			.element(mdn)
			.toHaveAccessibleDescription('Cascading Style Sheets is a stylesheet language.');
		// No site name: the hostname stands in, and a monogram replaces the favicon that can't load.
		await expect
			.element(screen.getByRole('link', { name: '2. Example post, example.com' }))
			.toBeInTheDocument();
		await expect.element(screen.getByText('e', { exact: true })).toBeInTheDocument();
	});

	it('caps the list and says how many sources there were', async () => {
		const links = Array.from({ length: 14 }, (_, i) => ({
			url: `https://site${i}.example/`,
			title: `Page ${i}`
		}));
		const screen = render(LinksWidget, { code: JSON.stringify({ links }), isIncomplete: false });
		await expect.element(screen.getByText('+2 more')).toBeInTheDocument();
		expect(screen.getByRole('link').elements()).toHaveLength(12);
	});

	it('loads remote favicons through the same-origin proxy, never directly', async () => {
		const code = JSON.stringify({
			links: [
				{
					url: 'https://www.thalia.example/book',
					title: 'A book',
					favicon: 'https://evil.example/leak.png?d=secret'
				},
				{ url: 'https://dictionary.cambridge.example/word', title: 'A word' }
			]
		});
		const screen = render(LinksWidget, { code, isIncomplete: false });
		const srcs = [...screen.container.querySelectorAll('img')].map((img) =>
			img.getAttribute('src')
		);
		expect(srcs).toEqual([
			'/api/favicon?host=thalia.example',
			'/api/favicon?host=dictionary.cambridge.example'
		]);
		const img = screen.container.querySelector('img')!;
		expect(img.getAttribute('loading')).toBe('lazy');
		expect(img.getAttribute('referrerpolicy')).toBe('no-referrer');
	});

	it('falls back to a monogram when a favicon fails to load', async () => {
		const screen = render(LinksWidget, { code: payload, isIncomplete: false });
		// The MDN fixture's favicon is a broken image, and the test server has no /api/favicon.
		await expect.element(screen.getByText('M', { exact: true })).toBeInTheDocument();
		await expect.element(screen.getByText('e', { exact: true })).toBeInTheDocument();
		const img = screen.container.querySelector('img[referrerpolicy="no-referrer"]');
		expect(img).toBeNull();
	});

	it('asks for confirmation before opening an external link', async () => {
		const open = vi.fn();
		vi.stubGlobal('open', open);
		const screen = render(LinksWidget, { code: payload, isIncomplete: false });
		await screen.getByRole('link', { name: /Example post/ }).click();
		await expect.element(page.getByText('Open external link?')).toBeInTheDocument();
		expect(open).not.toHaveBeenCalled();
		await page.getByRole('button', { name: 'Open link' }).click();
		expect(open).toHaveBeenCalledWith('https://www.example.com/post', '_blank', 'noreferrer');
	});
	it('fills cited URLs in from the tool cards and drops URLs no tool returned', async () => {
		const index = indexSources([
			{
				parts: [
					{
						type: 'tool-web_search',
						output: {
							content: [{ type: 'text', text: 'also https://seen.example/page' }],
							structuredContent: {
								sources: [
									{
										url: 'https://www.songkick.com/artists/1-lane-8',
										title: 'Lane 8 Tour Dates',
										site: 'Songkick'
									}
								]
							}
						}
					}
				]
			}
		]);
		const code = JSON.stringify({
			links: [
				{ url: 'http://songkick.com/artists/1-lane-8/' },
				'https://seen.example/page',
				{ url: 'https://made-up.example/never-fetched', title: 'Invented' }
			]
		});
		const screen = render(LinksWidget, {
			props: { code, isIncomplete: false },
			context: new Map([['sources', { current: index }]])
		});
		await expect
			.element(screen.getByRole('link', { name: '1. Lane 8 Tour Dates, Songkick (songkick.com)' }))
			.toBeInTheDocument();
		await expect
			.element(screen.getByRole('link', { name: /^2\. seen\.example\/page/ }))
			.toBeInTheDocument();
		expect(screen.getByRole('link').elements()).toHaveLength(2);
	});

	it('numbers links from one web search by their result numbers, as the answer cites them', async () => {
		const results = (lines: string[]) => ({
			type: 'tool-web_search',
			output: { content: [{ type: 'text', text: lines.join('\n\n') }] }
		});
		const one = indexSources([
			{
				parts: [
					results([
						'[1] SAP TechEd — sap.com\nhttps://www.sap.com/events/teched.html',
						'[2] Recap — news.sap.com\nhttps://news.sap.com/recap/',
						'[3] Barcelona — cloudmagazin.com\nhttps://www.cloudmagazin.com/en/teched/'
					])
				]
			}
		]);
		const code = JSON.stringify([
			'https://www.cloudmagazin.com/en/teched/',
			'https://www.sap.com/events/teched.html'
		]);
		const screen = render(LinksWidget, {
			props: { code, isIncomplete: false },
			context: new Map([['sources', { current: one }]])
		});
		const labels = () =>
			screen
				.getByRole('link')
				.elements()
				.map((a) => a.getAttribute('aria-label') ?? '');
		await expect.poll(labels).toHaveLength(2);
		expect(labels()[0]).toMatch(/^1\. .*sap\.com/);
		expect(labels()[1]).toMatch(/^3\. .*cloudmagazin\.com/);

		// From two different searches the numbers could clash: plain list order instead.
		const two = indexSources([
			{ parts: [results(['[1] A\nhttps://a.example/']), results(['[1] B\nhttps://b.example/'])] }
		]);
		const mixed = render(LinksWidget, {
			props: {
				code: JSON.stringify(['https://a.example/', 'https://b.example/']),
				isIncomplete: false
			},
			context: new Map([['sources', { current: two }]])
		});
		await expect.element(mixed.getByRole('link', { name: /^2\. b\.example/ })).toBeInTheDocument();
	});

	it('keeps every link when the conversation has no tool results to check against', async () => {
		const code = JSON.stringify({
			links: [{ url: 'https://from-memory.example/', title: 'Known' }]
		});
		const screen = render(LinksWidget, {
			props: { code, isIncomplete: false },
			context: new Map([['sources', { current: indexSources([]) }]])
		});
		await expect.element(screen.getByRole('link', { name: /Known/ })).toBeInTheDocument();
	});
});
