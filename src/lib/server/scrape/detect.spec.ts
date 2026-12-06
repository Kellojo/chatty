import { describe, expect, it } from 'vitest';
import { hasCredentials, isAppShell, isBotWall, isDocumentType, mayNeedBrowser } from './detect.js';

const words = (n: number) => Array.from({ length: n }, (_, i) => `word${i}`).join(' ');

describe('isBotWall', () => {
	it('treats bot-wall statuses and Cloudflare challenges as walls', () => {
		expect(isBotWall(403, new Headers(), '')).toBe(true);
		expect(isBotWall(429, new Headers(), '')).toBe(true);
		expect(isBotWall(503, new Headers(), '')).toBe(true);
		expect(isBotWall(200, new Headers({ 'cf-mitigated': 'challenge' }), '')).toBe(true);
	});

	it('recognizes challenge pages served with any status', () => {
		expect(isBotWall(200, new Headers(), '<html><title>Just a moment...</title></html>')).toBe(
			true
		);
		expect(isBotWall(200, new Headers(), '<title>Attention Required! | Cloudflare</title>')).toBe(
			true
		);
		expect(
			isBotWall(200, new Headers(), '<script src="https://ct.captcha-delivery.com/c.js">')
		).toBe(true);
	});

	it('leaves ordinary pages and other errors alone', () => {
		expect(isBotWall(200, new Headers(), '<title>Pur Tickets</title><p>Konzerte</p>')).toBe(false);
		expect(isBotWall(404, new Headers(), 'Not found')).toBe(false);
		expect(isBotWall(401, new Headers(), 'Log in')).toBe(false);
	});
});

describe('isDocumentType', () => {
	it('accepts PDFs and word processor files, not images or archives', () => {
		expect(isDocumentType('application/pdf')).toBe(true);
		expect(
			isDocumentType('application/vnd.openxmlformats-officedocument.wordprocessingml.document')
		).toBe(true);
		expect(isDocumentType('image/png')).toBe(false);
		expect(isDocumentType('application/zip')).toBe(false);
	});
});

describe('isAppShell', () => {
	it('flags a script page with next to no text', () => {
		expect(isAppShell('<div id="root"></div><script src="/app.js"></script>', 'Loading…')).toBe(
			true
		);
	});

	it('flags short pages that say they need JavaScript', () => {
		const text = `${words(40)} You need to enable JavaScript to run this app.`;
		expect(isAppShell('<noscript>…</noscript><script></script>', text)).toBe(true);
		expect(isAppShell('<p></p>', `${words(40)} Bitte aktiviere JavaScript.`)).toBe(true);
	});

	it('leaves pages with real text alone, even when they mention JavaScript', () => {
		expect(isAppShell('<script></script>', words(60))).toBe(false);
		expect(isAppShell('<p></p>', `${words(400)} enable JavaScript for comments`)).toBe(false);
		// Short, but no scripts that would add more.
		expect(isAppShell('<p>Hi</p>', 'Hi')).toBe(false);
	});
});

describe('mayNeedBrowser', () => {
	it('hints for short script pages only', () => {
		expect(mayNeedBrowser('<script></script>', words(50))).toBe(true);
		expect(mayNeedBrowser('<p></p>', words(50))).toBe(false);
		expect(mayNeedBrowser('<script></script>', words(500))).toBe(false);
	});
});

describe('hasCredentials', () => {
	it('spots user info and secret-looking query parameters', () => {
		expect(hasCredentials(new URL('https://user:pw@example.com/'))).toBe(true);
		expect(hasCredentials(new URL('https://example.com/?token=abc'))).toBe(true);
		expect(hasCredentials(new URL('https://example.com/file?X-Amz-Signature=1'))).toBe(true);
		expect(hasCredentials(new URL('https://example.com/?api_key=1'))).toBe(true);
	});

	it('allows ordinary URLs', () => {
		expect(hasCredentials(new URL('https://dice.fm/browse/miami?lng=de'))).toBe(false);
		expect(hasCredentials(new URL('https://example.com/search?q=token'))).toBe(false);
	});
});
