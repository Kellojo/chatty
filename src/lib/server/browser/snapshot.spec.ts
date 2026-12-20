import { describe, expect, it } from 'vitest';
import {
	checkWebUrl,
	condenseSnapshot,
	diffSnapshots,
	describeBrowserError,
	findInSnapshot,
	isBotCheck,
	MASK,
	redactSecrets,
	trimSnapshot
} from './snapshot.js';

const SNAPSHOT = [
	'- banner [ref=e1]:',
	'  - link "Home" [ref=e2]',
	'- main [ref=e3]:',
	'  - heading "Welcome" [level=1] [ref=e4]',
	'  - listitem [ref=e5]:',
	'    - text: Free shipping on orders',
	'  - button "Add to cart" [ref=e6]'
].join('\n');

describe('trimSnapshot', () => {
	it('keeps short snapshots as they are', () => {
		expect(trimSnapshot(SNAPSHOT, 10_000)).toBe(SNAPSHOT);
	});

	it('cuts at a line and says how much is left', () => {
		const out = trimSnapshot(SNAPSHOT, 60);
		expect(out.split('\n')[0]).toBe('- banner [ref=e1]:');
		expect(out).toMatch(/\[… \d+ more lines\. Use browser_find/);
		expect(out).not.toContain('Add to cart');
	});
});

describe('findInSnapshot', () => {
	it('finds lines case-insensitively, with the ref of a text match', () => {
		const out = findInSnapshot(SNAPSHOT, 'free SHIPPING');
		expect(out).toContain('1 match');
		expect(out).toContain('(inside: - listitem [ref=e5]:)');
	});

	it('says when nothing matches', () => {
		expect(findInSnapshot(SNAPSHOT, 'checkout')).toMatch(/No element/);
	});
});

describe('checkWebUrl', () => {
	it('accepts http(s) and adds https to bare hosts', () => {
		expect(checkWebUrl('example.com/a')).toBe('https://example.com/a');
		expect(checkWebUrl('http://example.com')).toBe('http://example.com/');
	});

	it('refuses other schemes and credentials', () => {
		for (const url of [
			'file:///etc/passwd',
			'javascript:alert(1)',
			'data:text/html,hi',
			'chrome://version'
		]) {
			expect(() => checkWebUrl(url)).toThrow(/only http and https/);
		}
		expect(() => checkWebUrl('https://user:pw@example.com')).toThrow(/credentials/);
	});
});

describe('describeBrowserError', () => {
	it('explains proxy refusals and timeouts', () => {
		expect(
			describeBrowserError(new Error('page.goto: net::ERR_TUNNEL_CONNECTION_FAILED at x'))
		).toMatch(/blocked/);
		expect(
			describeBrowserError(new Error('locator.click: Timeout 10000ms exceeded.\nCall log'))
		).toMatch(/timed out/);
	});
});

describe('redactSecrets', () => {
	const page = [
		'- textbox "User" [ref=e3]: ada',
		'- textbox "Password" [active] [ref=e5]: hunter2',
		'- textbox "PIN" [ref=e6]: 42',
		'- text: Your password hunter2 is weak'
	].join('\n');

	it('masks password field values and their echoes', () => {
		const out = redactSecrets(page, ['hunter2', '42']);
		expect(out).toContain('textbox "User" [ref=e3]: ada');
		expect(out).toContain(`textbox "Password" [active] [ref=e5]: ${MASK}`);
		expect(out).toContain(`textbox "PIN" [ref=e6]: ${MASK}`);
		expect(out).toContain(`Your password ${MASK} is weak`);
		expect(out).not.toMatch(/hunter2/);
	});

	it('leaves short values alone outside their field', () => {
		expect(redactSecrets('- text: 42 items', ['42'])).toBe('- text: 42 items');
	});

	it('changes nothing without secrets', () => {
		expect(redactSecrets(page, [])).toBe(page);
	});
});

describe('isBotCheck', () => {
	it("spots Cloudflare's verification page", () => {
		const page = [
			'Page: Just a moment... — https://auth.uber.com/v2',
			'',
			'- heading "Performing security verification" [level=2] [ref=e6]'
		].join('\n');
		expect(isBotCheck(page)).toBe(true);
	});

	it('spots CAPTCHAs', () => {
		expect(isBotCheck('- checkbox "I\'m not a robot" [ref=e3]')).toBe(true);
		expect(
			isBotCheck('- iframe "Widget containing a Cloudflare security challenge" [ref=e9]')
		).toBe(true);
		expect(isBotCheck('- generic: Verify you are human')).toBe(true);
	});

	it('leaves ordinary pages alone', () => {
		const page = ['Page: Sign in — https://example.com/login', '', '- textbox "Email" [ref=e2]'];
		expect(isBotCheck(page.join('\n'))).toBe(false);
	});
});

describe('condenseSnapshot', () => {
	const page = [
		'- main [ref=e1]:',
		'  - link "Tickets" [ref=e2]:',
		`    - /url: /buchung?${'x'.repeat(300)}`,
		'- contentinfo [ref=e9]:',
		'  - link "Impressum" [ref=e10]:',
		'    - /url: /impressum',
		'  - text: © DB'
	].join('\n');

	it('collapses the footer to one line with its ref', () => {
		const out = condenseSnapshot(page);
		expect(out).toContain('- contentinfo [ref=e9]: [footer, 3 lines hidden');
		expect(out).not.toContain('Impressum');
		expect(out).toContain('link "Tickets" [ref=e2]');
	});

	it('cuts very long link targets', () => {
		const url = condenseSnapshot(page).split('\n')[2];
		expect(url.length).toBeLessThan(140);
		expect(url.endsWith('…')).toBe(true);
	});
});

describe('diffSnapshots', () => {
	const before = [
		'- banner [ref=e1]:',
		'  - button "Anmelden" [ref=e2]',
		'- main [ref=e3]:',
		'  - heading "Welcome" [level=1] [ref=e4]',
		'  - list [ref=e5]:',
		'    - listitem [ref=e6]: One',
		'    - listitem [ref=e7]: Two',
		'    - listitem [ref=e8]: Three',
		'  - button "More" [ref=e9]'
	].join('\n');

	it('lists only new lines, with their parents', () => {
		const after = before.replace(
			'  - button "Anmelden" [ref=e2]',
			'  - button "Anmelden" [ref=e2]\n  - dialog "Login" [ref=e20]:\n    - textbox "Email" [ref=e21]'
		);
		const out = diffSnapshots(before, after)!;
		expect(out.startsWith('Changes since the last snapshot')).toBe(true);
		expect(out).toContain('- banner [ref=e1]:');
		expect(out).toContain('    - textbox "Email" [ref=e21]');
		expect(out).not.toContain('Welcome');
	});

	it('says when nothing changed, and counts removed lines', () => {
		expect(diffSnapshots(before, before)).toMatch(/: none\./);
		const out = diffSnapshots(before, before.replace('    - listitem [ref=e8]: Three\n', ''))!;
		expect(out).toContain('[1 line no longer on the page]');
	});

	it('gives up when most of the page is new', () => {
		expect(diffSnapshots(before, '- main [ref=e30]:\n  - heading "Other" [ref=e31]')).toBeNull();
	});
});

describe('condenseSnapshot noise', () => {
	it('unwraps nameless generics, drops empty leaves and redundant cursor marks', () => {
		const page = [
			'- main [ref=e1]:',
			'  - generic [ref=e2]:',
			'    - generic:',
			'      - link "Tickets" [ref=e3] [cursor=pointer]:',
			'        - /url: /t',
			'    - figure [ref=e4]',
			'  - generic [ref=e5] [cursor=pointer]: Anmelden',
			'  - button "Go" [ref=e6]'
		].join('\n');
		expect(condenseSnapshot(page)).toBe(
			[
				'- main [ref=e1]:',
				'  - link "Tickets" [ref=e3]:',
				'    - /url: /t',
				'  - generic [ref=e5] [cursor=pointer]: Anmelden',
				'  - button "Go" [ref=e6]'
			].join('\n')
		);
	});
});
