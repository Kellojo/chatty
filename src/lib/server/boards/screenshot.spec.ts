import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BoardItem } from '$lib/boards/items.js';

vi.resetModules();
process.env.DATABASE_PATH = ':memory:';

const { getDb, closeDb } = await import('../db/index.js');
const { rememberToolImages } = await import('../db/repo/tool-images.js');
const { imageSources } = await import('./screenshot.js');

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const image = (id: string, src: string) =>
	({ id, type: 'image', props: { src } }) as unknown as BoardItem;

const realFetch = globalThis.fetch;
const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
	closeDb();
	getDb()
		.prepare(
			'INSERT INTO "user" (id, name, email, emailVerified, createdAt, updatedAt, role) VALUES (?, ?, ?, 0, 0, 0, ?)'
		)
		.run('u1', 'A', 'a@example.com', 'user');
	fetchMock.mockReset().mockImplementation(async () => new Response(PNG));
	globalThis.fetch = fetchMock;
});
afterEach(() => {
	globalThis.fetch = realFetch;
});

describe('imageSources', () => {
	it('inlines allowed remote images and never contacts the others', async () => {
		rememberToolImages(getDb(), 'u1', ['https://cdn.example/found.png']);
		const out = await imageSources(getDb(), 'u1', 'c1', [
			image('found', 'https://cdn.example/found.png'),
			image('guess', 'https://evil.example/?d=secret')
		]);
		expect([...out]).toEqual([['found', `data:image/png;base64,${PNG.toString('base64')}`]]);
		expect(fetchMock.mock.calls.map((c) => String(c[0]))).toEqual([
			'https://cdn.example/found.png'
		]);
	});
});
