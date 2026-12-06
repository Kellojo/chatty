import { beforeAll, describe, expect, it, vi } from 'vitest';

vi.resetModules();
process.env.DATABASE_PATH = ':memory:';

const { getDb } = await import('../index.js');
const { isToolImage, purgeToolImages, rememberToolImages } = await import('./tool-images.js');

beforeAll(() => {
	const db = getDb();
	for (const id of ['u1', 'u2']) {
		db.prepare(
			'INSERT INTO "user" (id, name, email, emailVerified, createdAt, updatedAt, role) VALUES (?, ?, ?, 0, 0, 0, \'user\')'
		).run(id, id, `${id}@example.com`);
	}
});

describe('tool images', () => {
	it('records exact http(s) URLs per user and finds them in normalized form', () => {
		const db = getDb();
		const n = rememberToolImages(db, 'u1', [
			'https://cdn.example/a.png',
			'HTTPS://CDN.example/b.jpg#frag',
			'https://cdn.example/a.png',
			'javascript:alert(1)',
			'/relative.png',
			'https://user:pw@cdn.example/c.png',
			`https://cdn.example/${'x'.repeat(3000)}.png`,
			null,
			undefined
		]);
		expect(n).toBe(2);
		expect(isToolImage(db, 'u1', 'https://cdn.example/a.png')).toBe(true);
		expect(isToolImage(db, 'u1', 'https://cdn.example/a.png#anything')).toBe(true);
		expect(isToolImage(db, 'u1', 'https://cdn.example/b.jpg')).toBe(true);
		// Exact URLs only: no other path, query or host, and no other user.
		expect(isToolImage(db, 'u1', 'https://cdn.example/a.png?d=secret')).toBe(false);
		expect(isToolImage(db, 'u1', 'https://cdn.example/c.png')).toBe(false);
		expect(isToolImage(db, 'u1', 'https://other.example/a.png')).toBe(false);
		expect(isToolImage(db, 'u2', 'https://cdn.example/a.png')).toBe(false);
		expect(isToolImage(db, 'u1', 'not a url')).toBe(false);
	});

	it('refreshes seen_at on repeat and purges images not seen since the cutoff', () => {
		const db = getDb();
		rememberToolImages(db, 'u2', ['https://old.example/x.png'], 1000);
		rememberToolImages(db, 'u2', ['https://fresh.example/y.png'], 1000);
		rememberToolImages(db, 'u2', ['https://fresh.example/y.png'], 5000);
		expect(purgeToolImages(db, 2000)).toBe(1);
		expect(isToolImage(db, 'u2', 'https://old.example/x.png')).toBe(false);
		expect(isToolImage(db, 'u2', 'https://fresh.example/y.png')).toBe(true);
	});
});
