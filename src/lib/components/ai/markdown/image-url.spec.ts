import { describe, expect, it } from 'vitest';
import {
	autoImageUrl,
	inlineImageUrl,
	normalizeImageUrl,
	proxiedImageUrl,
	toolResultsMention
} from './image-url.js';

describe('inlineImageUrl', () => {
	it('keeps inline data:image URIs', () => {
		expect(inlineImageUrl(' data:image/png;base64,AAAA ')).toBe('data:image/png;base64,AAAA');
		expect(inlineImageUrl('DATA:image/svg+xml,<svg/>')).toBe('DATA:image/svg+xml,<svg/>');
	});

	it('drops remote, relative and non-image URLs', () => {
		expect(inlineImageUrl('https://evil.example/p.png?d=secret')).toBeNull();
		expect(inlineImageUrl('//evil.example/p.png')).toBeNull();
		expect(inlineImageUrl('/recipes/c39/x.jpg')).toBeNull();
		expect(inlineImageUrl('data:text/html,<b>x</b>')).toBeNull();
		expect(inlineImageUrl(42)).toBeNull();
	});
});

describe('normalizeImageUrl / proxiedImageUrl', () => {
	it('keeps absolute http(s) URLs without credentials, dropping the fragment', () => {
		expect(normalizeImageUrl(' HTTPS://Cdn.Example/a b.png#x ')).toBe(
			'https://cdn.example/a%20b.png'
		);
		expect(proxiedImageUrl('https://cdn.example/a.png?w=1&h=2')).toBe(
			`/api/image?url=${encodeURIComponent('https://cdn.example/a.png?w=1&h=2')}`
		);
	});

	it('refuses everything else', () => {
		for (const v of [
			'//cdn.example/a.png',
			'/local.png',
			'javascript:alert(1)',
			'data:image/png;base64,AAAA',
			'https://user:pw@cdn.example/a.png',
			`https://cdn.example/${'x'.repeat(3000)}`,
			42
		]) {
			expect(proxiedImageUrl(v)).toBeNull();
		}
	});
});

describe('autoImageUrl', () => {
	const fetchPart = {
		type: 'dynamic-tool',
		toolName: 'fetch',
		state: 'output-available',
		output: {
			content: [{ type: 'text', text: 'Photos\n\n![A](https://cdn.example/a.png)' }],
			structuredContent: {
				sources: [{ url: 'https://x.example/', image: 'https://cdn.example/og.jpg' }]
			}
		}
	};
	const scope = { parts: [{ type: 'text', text: 'https://cdn.example/fake.png' }, fetchPart] };

	it('proxies images the reply’s tool results returned, from text or structured content', () => {
		expect(autoImageUrl('https://cdn.example/a.png', scope)).toBe(
			proxiedImageUrl('https://cdn.example/a.png')
		);
		expect(autoImageUrl('https://cdn.example/og.jpg', scope)).toBe(
			proxiedImageUrl('https://cdn.example/og.jpg')
		);
		expect(toolResultsMention(scope, 'https://cdn.example/og.jpg')).toBe(true);
	});

	it('proxies images an earlier message’s tool returned, for a re-rendered list', () => {
		const later = { parts: [{ type: 'text', text: 'Same list again' }], earlier: [fetchPart] };
		expect(autoImageUrl('https://cdn.example/a.png', later)).toBe(
			proxiedImageUrl('https://cdn.example/a.png')
		);
		expect(autoImageUrl('https://cdn.example/a.png', { parts: [] })).toBeNull();
	});

	it('leaves everything else alone', () => {
		// Only in the reply's own text, not a tool result.
		expect(autoImageUrl('https://cdn.example/fake.png', scope)).toBeNull();
		expect(autoImageUrl('https://evil.example/?d=secret', scope)).toBeNull();
		expect(autoImageUrl('https://cdn.example/a.png', null)).toBeNull();
		// A call still running has no result yet.
		const running = { parts: [{ ...fetchPart, state: 'input-available' }] };
		expect(autoImageUrl('https://cdn.example/a.png', running)).toBeNull();
	});

	it('proxies any image on a trusted host, with or without tool results', () => {
		const trusted = ['wow.zamimg.com'];
		const icon = 'https://wow.zamimg.com/images/wow/icons/small/inv_shirt_04.jpg';
		expect(autoImageUrl(icon, null, trusted)).toBe(proxiedImageUrl(icon));
		expect(autoImageUrl(icon, scope, trusted)).toBe(proxiedImageUrl(icon));
		expect(autoImageUrl('https://zamimg.com/x.jpg', null, trusted)).toBeNull();
		expect(autoImageUrl('https://wow.zamimg.com.evil.example/x.jpg', null, trusted)).toBeNull();
		expect(autoImageUrl('https://user:pw@wow.zamimg.com/x.jpg', null, trusted)).toBeNull();
	});
});
