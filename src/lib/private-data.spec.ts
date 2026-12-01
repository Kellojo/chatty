import { describe, expect, it } from 'vitest';
import {
	autoPrivacyNoticePart,
	privacyCheckCopy,
	onlyPrivacyNotices,
	PRIVACY_NOTICE_PART,
	readPrivacyNotice
} from './private-data.js';
import { hasVisibleContent } from './components/app/timeline.js';

describe('privacy notice part', () => {
	it('reads the reason, with a fallback for bad data', () => {
		expect(
			readPrivacyNotice({ type: PRIVACY_NOTICE_PART, data: { reason: 'a private note' } } as never)
		).toEqual({
			reason: 'a private note'
		});
		expect(readPrivacyNotice({ type: PRIVACY_NOTICE_PART, data: {} } as never)).toEqual({
			reason: 'private data'
		});
		expect(readPrivacyNotice({ type: 'text' })).toBeNull();
	});

	it('reads what the automatic check found, and ignores bad source or labels', () => {
		expect(readPrivacyNotice(autoPrivacyNoticePart('message', ['health'], 'r'))).toEqual({
			reason: 'r',
			source: 'message',
			labels: ['health']
		});
		expect(
			readPrivacyNotice({
				type: PRIVACY_NOTICE_PART,
				data: { reason: 'r', source: 'tool', labels: [1] }
			} as never)
		).toEqual({ reason: 'r' });
	});

	it("tells a refused turn's reply (only notices) from a real one", () => {
		expect(onlyPrivacyNotices([autoPrivacyNoticePart('message', ['health'], 'r')])).toBe(true);
		expect(onlyPrivacyNotices([])).toBe(false);
		expect(
			onlyPrivacyNotices([{ type: PRIVACY_NOTICE_PART }, { type: 'text', text: 'hi' } as never])
		).toBe(false);
	});

	it('counts as visible content in a reply', () => {
		expect(hasVisibleContent([{ type: 'step-start' }, { type: PRIVACY_NOTICE_PART }])).toBe(true);
	});
});

describe('privacyCheckCopy', () => {
	it('shows a running or clean check as a quiet mark, not a line', () => {
		const message = privacyCheckCopy({ kind: 'message', state: 'checking' });
		expect(message.row).toBeNull();
		// The thinking line says it in words while a message's check holds up the turn.
		expect(message.mark).toMatchObject({
			state: 'checking',
			label: 'Checking your message for private data',
			inline: null
		});
		expect(privacyCheckCopy({ kind: 'reply', state: 'checking' }).mark?.inline).toBe(
			'Checking for private data…'
		);
		expect(privacyCheckCopy({ kind: 'reply', state: 'clear' })).toMatchObject({
			row: null,
			mark: { state: 'clear', label: 'No private data found' }
		});
	});

	it('never claims attachments it could not read were checked', () => {
		expect(
			privacyCheckCopy({ kind: 'message', state: 'clear', unread: ['images', 'pdfs'] }).mark
		).toMatchObject({
			label: 'No private data found in the text',
			detail: expect.stringMatching(/^Images and PDFs aren't checked\. /)
		});
	});

	it('warns when a message went out unchecked', () => {
		for (const state of ['late', 'failed', 'paused'] as const) {
			expect(privacyCheckCopy({ kind: 'message', state }).row?.tone).toBe('warn');
		}
		expect(privacyCheckCopy({ kind: 'message', state: 'late' }).row?.text).toBe(
			'The check is slow, so your message was sent unchecked. Still checking'
		);
		// A slow reply check still runs: nothing went anywhere.
		expect(privacyCheckCopy({ kind: 'reply', state: 'late' })).toMatchObject({
			row: null,
			mark: { state: 'checking', inline: 'Still checking for private data…' }
		});
		expect(privacyCheckCopy({ kind: 'message', state: 'paused', repeat: true }).row).toBeNull();
	});

	it('leaves a chat it made private to the privacy notice', () => {
		expect(
			privacyCheckCopy({ kind: 'message', state: 'private', labels: ['health'], promoted: true })
		).toEqual({ row: null, mark: null });
		expect(
			privacyCheckCopy({ kind: 'message', state: 'private', labels: ['health'], promoted: false })
				.row?.text
		).toBe('Looked like private data (health); the chat stays public, as you chose');
	});
});
