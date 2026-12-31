import { describe, expect, it } from 'vitest';
import { untrustedFileType } from './untrustedFile.js';

describe('untrustedFileType', () => {
	it.each([
		'text/javascript',
		'application/javascript; charset=utf-8',
		'application/x-javascript',
		'Application/ECMAScript',
		'text/jscript'
	])('serves %s as plain text', (mime) => {
		expect(untrustedFileType(mime)).toBe('text/plain; charset=utf-8');
	});

	it.each(['image/png', 'text/html', 'application/json', 'application/pdf'])(
		'leaves %s alone',
		(mime) => {
			expect(untrustedFileType(mime)).toBe(mime);
		}
	);
});
