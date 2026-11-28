import { describe, expect, it } from 'vitest';
import {
	autoPrivacyNoticePart,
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
