import { describe, expect, it } from 'vitest';
import type { FilePart } from './chat-send.js';
import { messageClipboardHtml, pastedAttachments } from './message-clipboard.js';

const file: FilePart = {
	type: 'file',
	url: '/api/conversations/c1/attachments/a1',
	mediaType: 'image/png',
	filename: 'shot "1" <&>.png'
};

describe('message clipboard', () => {
	it('round-trips attachments through the copied HTML', () => {
		const html = messageClipboardHtml('Look at <this>', [file], 'https://chat.example');
		expect(html).toContain('Look at &lt;this&gt;');
		expect(html).toContain('href="https://chat.example/api/conversations/c1/attachments/a1"');
		// Pasting may wrap the fragment in more markup.
		expect(pastedAttachments(`<html><body><!--StartFragment-->${html}</body></html>`)).toEqual([
			file
		]);
	});

	it('ignores pastes without the marker or with foreign URLs', () => {
		expect(pastedAttachments(null)).toEqual([]);
		expect(pastedAttachments('<p>hi</p>')).toEqual([]);
		expect(pastedAttachments('<div data-chatty-attachments="%7Bnope">')).toEqual([]);
		const foreign = messageClipboardHtml(
			'',
			[
				{ ...file, url: 'https://evil.example/x' },
				{ ...file, url: '/api/admin/delete-everything' }
			],
			''
		);
		expect(pastedAttachments(foreign)).toEqual([]);
	});
});
