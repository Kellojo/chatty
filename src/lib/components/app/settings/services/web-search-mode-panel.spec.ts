import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import WebSearchModePanel from './WebSearchModePanel.svelte';

describe('WebSearchModePanel', () => {
	// The browser closes a <p> at the first <div>, so the page no longer matches what Svelte
	// rendered and Settings → Services came up empty when loaded directly.
	it('renders no block inside a paragraph', () => {
		const { body } = render(WebSearchModePanel, {
			props: {
				info: {
					searxng: { source: null, url: null },
					brave: { source: 'app', hint: '1234' },
					perplexity: { source: 'app', hint: '5678' },
					defaultProvider: 'brave',
					mode: 'combined',
					backupOnly: [],
					order: {
						fallback: ['brave', 'perplexity'],
						combined: ['brave', 'perplexity'],
						backup: []
					}
				}
			}
		});
		expect(body).toContain('How searches run');
		const paragraphs = body.match(/<p[ >].*?<\/p>/gs) ?? [];
		expect(paragraphs.filter((p) => /<(div|ul|ol|p)[ >]/.test(p.slice(2)))).toEqual([]);
	});
});
