import { describe, expect, it } from 'vitest';
import { bodyLimitHandle, MAX_PUBLIC_BODY_BYTES } from './bodyLimit.js';

const send = async (path: string, headers: Record<string, string>) =>
	(
		await bodyLimitHandle({
			event: {
				url: new URL(path, 'https://chat.example'),
				request: { headers: new Headers(headers) }
			},
			resolve: () => new Response('ok')
		} as never)
	).status;

describe('bodyLimitHandle', () => {
	const tooBig = { 'content-length': String(MAX_PUBLIC_BODY_BYTES + 1) };

	it('refuses large bodies, and ones of unknown length, on endpoints anyone can call', async () => {
		expect(await send('/api/oauth/token', tooBig)).toBe(413);
		expect(await send('/api/auth/sign-in/email', tooBig)).toBe(413);
		expect(await send('/api/oauth/register', { 'transfer-encoding': 'chunked' })).toBe(411);
	});

	it('leaves small bodies and other routes alone', async () => {
		expect(await send('/api/oauth/token', { 'content-length': '300' })).toBe(200);
		expect(await send('/api/auth/get-session', {})).toBe(200);
		expect(await send('/api/conversations/x/attachments', tooBig)).toBe(200);
	});
});
