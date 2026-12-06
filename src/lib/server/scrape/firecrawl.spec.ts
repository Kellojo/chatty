import { describe, expect, it } from 'vitest';
import { creditUsage, FirecrawlError, MAX_DOCUMENT_PAGES, scrape } from './firecrawl.js';

const BASE = 'https://api.firecrawl.dev';

/** A fetch stand-in that records its calls and answers with `status` and `body`. */
function fakeFetch(status: number, body: unknown) {
	const calls: { url: string; init: RequestInit }[] = [];
	const impl = (async (url: string, init: RequestInit) => {
		calls.push({ url, init });
		return new Response(JSON.stringify(body), {
			status,
			headers: { 'content-type': 'application/json' }
		});
	}) as unknown as typeof fetch;
	return { impl, calls };
}

describe('scrape', () => {
	it('asks v2 for the rendered HTML of a page, with the key', async () => {
		const { impl, calls } = fakeFetch(200, {
			success: true,
			data: {
				rawHtml: '<html><body>Rendered</body></html>',
				metadata: { title: 'Shop', url: 'https://example.com/final', statusCode: 200 }
			}
		});
		const out = await scrape(BASE, 'fc-key', 'https://example.com/', 'html', {}, impl);
		expect(out).toEqual({
			kind: 'html',
			url: 'https://example.com/final',
			html: '<html><body>Rendered</body></html>',
			title: 'Shop'
		});
		expect(calls[0].url).toBe('https://api.firecrawl.dev/v2/scrape');
		expect(new Headers(calls[0].init.headers).get('authorization')).toBe('Bearer fc-key');
		const body = JSON.parse(String(calls[0].init.body));
		expect(body).toMatchObject({ url: 'https://example.com/', formats: ['rawHtml'] });
	});

	it('asks for markdown for documents and caps their pages', async () => {
		const { impl, calls } = fakeFetch(200, {
			success: true,
			data: { markdown: '# Menu', metadata: { sourceURL: 'https://example.com/menu.pdf' } }
		});
		const out = await scrape(BASE, 'k', 'https://example.com/menu.pdf', 'document', {}, impl);
		expect(out.markdown).toBe('# Menu');
		expect(out.url).toBe('https://example.com/menu.pdf');
		const body = JSON.parse(String(calls[0].init.body));
		expect(body.formats).toEqual(['markdown']);
		expect(body.parsers).toEqual([{ type: 'pdf', maxPages: MAX_DOCUMENT_PAGES }]);
	});

	it('sends no authorization header without a key (self-hosted)', async () => {
		const { impl, calls } = fakeFetch(200, { data: { rawHtml: '<p>x</p>' } });
		await scrape('http://firecrawl:3002/', null, 'https://example.com/', 'html', {}, impl);
		expect(calls[0].url).toBe('http://firecrawl:3002/v2/scrape');
		expect(new Headers(calls[0].init.headers).has('authorization')).toBe(false);
	});

	it('reports a rejected key and used-up credits as such', async () => {
		const rejected = scrape(BASE, 'k', 'https://e.com/', 'html', {}, fakeFetch(401, {}).impl);
		await expect(rejected).rejects.toMatchObject({ rejected: true });
		const broke = scrape(
			BASE,
			'k',
			'https://e.com/',
			'html',
			{},
			fakeFetch(402, { success: false, error: 'Payment Required' }).impl
		);
		await expect(broke).rejects.toMatchObject({ outOfCredits: true });
	});

	it('fails when the browser got an error page too, or no content', async () => {
		const blocked = fakeFetch(200, {
			data: { rawHtml: '<p>no</p>', metadata: { statusCode: 403 } }
		});
		await expect(scrape(BASE, 'k', 'https://e.com/', 'html', {}, blocked.impl)).rejects.toThrow(
			/answered 403/
		);
		const empty = fakeFetch(200, { data: { metadata: { error: 'Page failed to load' } } });
		await expect(scrape(BASE, 'k', 'https://e.com/', 'html', {}, empty.impl)).rejects.toThrow(
			'Page failed to load'
		);
	});

	it('passes a cancellation through instead of calling it a Firecrawl failure', async () => {
		const controller = new AbortController();
		const reason = new Error('cancelled');
		const impl = (async () => {
			controller.abort(reason);
			throw new Error('aborted');
		}) as unknown as typeof fetch;
		await expect(
			scrape(BASE, 'k', 'https://e.com/', 'html', { signal: controller.signal }, impl)
		).rejects.toBe(reason);
	});
});

describe('creditUsage', () => {
	it('reads the team balance', async () => {
		const { impl, calls } = fakeFetch(200, {
			success: true,
			data: {
				remainingCredits: 873,
				planCredits: 1000,
				billingPeriodStart: '2026-12-01T00:00:00Z',
				billingPeriodEnd: '2027-01-01T00:00:00Z'
			}
		});
		expect(await creditUsage(BASE, 'k', {}, impl)).toEqual({
			remaining: 873,
			plan: 1000,
			periodEnd: '2027-01-01T00:00:00Z'
		});
		expect(calls[0].url).toBe('https://api.firecrawl.dev/v2/team/credit-usage');
	});

	it('throws on an unexpected answer', async () => {
		await expect(creditUsage(BASE, 'k', {}, fakeFetch(200, { data: {} }).impl)).rejects.toThrow(
			FirecrawlError
		);
	});
});
