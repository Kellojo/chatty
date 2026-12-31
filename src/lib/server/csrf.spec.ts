import { describe, expect, it, vi } from 'vitest';

const settings = vi.hoisted(() => ({ ORIGIN: 'https://chat.example' as string | undefined }));
vi.mock('./config.js', () => ({ config: settings }));
const { csrfHandle } = await import('./csrf.js');

const send = async (headers: Record<string, string>, path = '/api/users', method = 'POST') => {
	const url = new URL(path, 'https://chat.example');
	// `new Request` adds a content type for string bodies; bytes have none, like a Blob in fetch.
	const body = method === 'GET' ? undefined : new TextEncoder().encode('{"a":1}');
	const request = new Request(url, { method, headers, body });
	const res = await csrfHandle({
		event: { request, url },
		resolve: () => new Response('ok')
	} as never);
	return res.status;
};

const SIBLING = { origin: 'https://notes.example' };

describe('csrfHandle', () => {
	it('refuses another site’s page whatever the content type is', async () => {
		expect(await send(SIBLING)).toBe(403);
		expect(await send({ ...SIBLING, 'content-type': 'application/json' })).toBe(403);
		expect(await send({ ...SIBLING, 'content-type': 'text/plain' })).toBe(403);
		expect(await send({ origin: 'null' })).toBe(403);
		expect(await send(SIBLING, '/api/users', 'DELETE')).toBe(403);
	});

	it('lets the app’s own requests and clients that aren’t browsers through', async () => {
		const own = { origin: 'https://chat.example', 'content-type': 'application/json' };
		expect(await send(own)).toBe(200);
		expect(await send({ 'content-type': 'application/json' })).toBe(200);
		expect(await send({})).toBe(200);
		expect(await send(SIBLING, '/api/users', 'GET')).toBe(200);
	});

	it('lets API keys and the OAuth endpoints work from anywhere', async () => {
		const key = { authorization: 'Bearer aic_x' };
		expect(await send({ ...SIBLING, ...key }, '/api/v1/chat/completions')).toBe(200);
		// An OpenAI client uploading audio sends a form and no Origin.
		const form = { ...key, 'content-type': 'multipart/form-data; boundary=x' };
		expect(await send(form, '/api/v1/audio/transcriptions')).toBe(200);
		expect(await send(SIBLING, '/api/oauth/token')).toBe(200);
	});

	it('refuses a native form that posts to the API, even from a page of the app', async () => {
		const form = {
			origin: 'https://chat.example',
			'content-type': 'text/plain',
			'sec-fetch-mode': 'navigate'
		};
		expect(await send(form)).toBe(403);
		// The system's share sheet navigates to this one.
		expect(await send(form, '/share-target')).toBe(200);
	});

	it('compares only the host when the server had to guess its scheme', async () => {
		settings.ORIGIN = undefined;
		try {
			expect(await send({ origin: 'http://chat.example' })).toBe(200);
			expect(await send(SIBLING)).toBe(403);
		} finally {
			settings.ORIGIN = 'https://chat.example';
		}
	});
});
