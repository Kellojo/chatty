import { describe, expect, it } from 'vitest';
import { dataUrlSize } from './image-bytes';

describe('dataUrlSize', () => {
	it('counts decoded base64 bytes, minus padding', () => {
		expect(dataUrlSize(`data:image/png;base64,${btoa('abcd')}`)).toBe(4);
		expect(dataUrlSize(`data:image/png;base64,${btoa('abcde')}`)).toBe(5);
		expect(dataUrlSize(`data:image/png;base64,${btoa('abcdef')}`)).toBe(6);
	});

	it('counts percent-encoded payloads as UTF-8', () => {
		expect(dataUrlSize('data:image/svg+xml,%3Csvg%3E%C3%A9')).toBe(7);
	});

	it('gives up on a malformed URL', () => {
		expect(dataUrlSize('data:nothing')).toBeNull();
	});
});
