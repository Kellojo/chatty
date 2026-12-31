import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

vi.resetModules();
process.env.DATABASE_PATH = ':memory:';
delete process.env.ALLOW_PRIVATE_NETWORK_FETCH;

const { getDb } = await import('$lib/server/db/index.js');
const { rememberToolImages } = await import('$lib/server/db/repo/tool-images.js');
const { setUserSetting } = await import('$lib/server/db/repo/user-settings.js');
const { MAX_REMOTE_IMAGE_BYTES } = await import('$lib/server/net/remote-image.js');
const { GET, POST } = await import('./+server.js');

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const SVG = '<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"><script>x</script></svg>';

const RECORDED = [
	'https://cdn.example/photo.png',
	'https://cdn.example/vector.svg',
	'https://cdn.example/huge.png',
	'https://cdn.example/page.html',
	'https://cdn.example/moved.png',
	'https://cdn.example/to-lan.png',
	'https://cdn.example/to-ftp.png',
	'http://127.0.0.1:8080/admin.png',
	'http://169.254.169.254/latest/meta-data',
	'http://[::1]/x.png'
];

beforeAll(() => {
	const db = getDb();
	for (const id of ['u1', 'u2']) {
		db.prepare(
			'INSERT INTO "user" (id, name, email, emailVerified, createdAt, updatedAt, role) VALUES (?, ?, ?, 0, 0, 0, \'user\')'
		).run(id, id, `${id}@example.com`);
	}
	rememberToolImages(db, 'u1', RECORDED);
	setUserSetting(db, 'u2', 'trustedImageHosts', ['icons.example']);
});

const fetchMock = vi.fn<typeof fetch>();
const realFetch = globalThis.fetch;
afterEach(() => {
	globalThis.fetch = realFetch;
	fetchMock.mockReset();
});

function stubFetch(impl: (url: string) => Response) {
	fetchMock.mockImplementation(async (input) => impl(String(input)));
	globalThis.fetch = fetchMock;
}

const fetchedUrls = () => fetchMock.mock.calls.map((c) => String(c[0]));

function call(target: string, locals: object = { user: { id: 'u1' } }) {
	const url = new URL(`http://localhost/api/image?url=${encodeURIComponent(target)}`);
	return Promise.resolve(GET({ url, locals } as never));
}

async function expectNotFound(res: Response) {
	expect(res.status).toBe(404);
	expect(res.headers.get('cache-control')).toBe('no-store');
	expect(await res.text()).toBe('');
}

describe('GET /api/image', () => {
	it('requires a signed-in user', async () => {
		await expect(call('https://cdn.example/photo.png', {})).rejects.toMatchObject({ status: 401 });
	});

	it('serves a recorded image, sniffed and sandboxed, without credentials', async () => {
		stubFetch(() => new Response(PNG, { headers: { 'content-type': 'application/octet-stream' } }));
		const res = await call('https://cdn.example/photo.png#ignored');
		expect(res.status).toBe(200);
		expect(res.headers.get('content-type')).toBe('image/png');
		expect(res.headers.get('cache-control')).toBe('private, max-age=86400');
		expect(res.headers.get('x-content-type-options')).toBe('nosniff');
		expect(res.headers.get('content-security-policy')).toContain('sandbox');
		expect(Buffer.from(await res.arrayBuffer())).toEqual(PNG);
		expect(fetchedUrls()).toEqual(['https://cdn.example/photo.png']);
		const init = fetchMock.mock.calls[0][1];
		const headers = new Headers(init?.headers);
		expect(headers.has('cookie')).toBe(false);
		expect(headers.has('authorization')).toBe(false);
		expect(init?.credentials).toBe('omit');
		expect(init?.signal).toBeInstanceOf(AbortSignal);
	});

	it('never contacts a URL that was not recorded for this user', async () => {
		stubFetch(() => new Response(PNG));
		await expectNotFound(await call('https://cdn.example/photo.png?d=secret'));
		await expectNotFound(await call('https://evil.example/photo.png'));
		await expectNotFound(await call('https://cdn.example/photo.png', { user: { id: 'u2' } }));
		await expectNotFound(await call('javascript:alert(1)'));
		await expectNotFound(await call(''));
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it('serves an image after the user clicked to load it', async () => {
		const target = 'https://clicked.example/a.png?size=2';
		const post = (body: unknown, locals: object = { user: { id: 'u1' } }) =>
			Promise.resolve(
				POST({
					locals,
					request: new Request('http://localhost/api/image', {
						method: 'POST',
						body: JSON.stringify(body)
					})
				} as never)
			);
		stubFetch(() => new Response(PNG));
		await expect(post({ url: target }, {})).rejects.toMatchObject({ status: 401 });
		await expect(post({ url: 'javascript:alert(1)' })).rejects.toMatchObject({ status: 400 });
		await expectNotFound(await call(target));
		expect((await post({ url: target })).status).toBe(204);
		expect((await call(target)).status).toBe(200);
		await expectNotFound(await call(target, { user: { id: 'u2' } }));
	});

	it('refuses SVG and non-image bodies whatever their declared type', async () => {
		stubFetch((url) =>
			url.endsWith('.svg')
				? new Response(SVG, { headers: { 'content-type': 'image/svg+xml' } })
				: new Response('<html>not an image</html>', { headers: { 'content-type': 'image/png' } })
		);
		await expectNotFound(await call('https://cdn.example/vector.svg'));
		await expectNotFound(await call('https://cdn.example/page.html'));
	});

	it('refuses images over the size cap', async () => {
		const big = Buffer.alloc(MAX_REMOTE_IMAGE_BYTES + 1);
		PNG.copy(big);
		stubFetch(() => new Response(big, { headers: { 'content-type': 'image/png' } }));
		await expectNotFound(await call('https://cdn.example/huge.png'));
	});

	it('refuses private, loopback and link-local addresses without fetching them', async () => {
		stubFetch(() => new Response(PNG, { headers: { 'content-type': 'image/png' } }));
		await expectNotFound(await call('http://127.0.0.1:8080/admin.png'));
		await expectNotFound(await call('http://169.254.169.254/latest/meta-data'));
		await expectNotFound(await call('http://[::1]/x.png'));
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it('re-checks every redirect hop: public http(s) is followed, LAN and other schemes are not', async () => {
		stubFetch((url) => {
			if (url === 'https://cdn.example/moved.png') {
				return new Response(null, {
					status: 302,
					headers: { location: 'https://img.example/final.png' }
				});
			}
			if (url === 'https://cdn.example/to-lan.png') {
				return new Response(null, { status: 301, headers: { location: 'http://10.0.0.5/x.png' } });
			}
			if (url === 'https://cdn.example/to-ftp.png') {
				return new Response(null, { status: 302, headers: { location: 'ftp://cdn.example/x' } });
			}
			return new Response(PNG, { headers: { 'content-type': 'image/png' } });
		});
		expect((await call('https://cdn.example/moved.png')).status).toBe(200);
		await expectNotFound(await call('https://cdn.example/to-lan.png'));
		await expectNotFound(await call('https://cdn.example/to-ftp.png'));
		expect(fetchedUrls()).toEqual([
			'https://cdn.example/moved.png',
			'https://img.example/final.png',
			'https://cdn.example/to-lan.png',
			'https://cdn.example/to-ftp.png'
		]);
	});

	it('serves any image on a host the user trusts, but no redirect off that host', async () => {
		const u2 = { user: { id: 'u2' } };
		stubFetch((url) => {
			if (url === 'https://icons.example/old.png') {
				return new Response(null, { status: 301, headers: { location: '/new.png' } });
			}
			if (url === 'https://icons.example/leak.png') {
				return new Response(null, {
					status: 302,
					headers: { location: 'https://evil.example/x.png' }
				});
			}
			return new Response(PNG, { headers: { 'content-type': 'image/png' } });
		});
		expect((await call('https://icons.example/a/b.png?any', u2)).status).toBe(200);
		expect((await call('https://icons.example/old.png', u2)).status).toBe(200);
		await expectNotFound(await call('https://icons.example/leak.png', u2));
		// Neither another user's trust nor a subdomain of the trusted host counts.
		await expectNotFound(await call('https://icons.example/a.png'));
		await expectNotFound(await call('https://sub.icons.example/a.png', u2));
		expect(fetchedUrls()).toEqual([
			'https://icons.example/a/b.png?any',
			'https://icons.example/old.png',
			'https://icons.example/new.png',
			'https://icons.example/leak.png'
		]);
	});

	it('answers upstream errors with a 404', async () => {
		stubFetch(() => new Response('gone', { status: 410 }));
		await expectNotFound(await call('https://cdn.example/photo.png'));
	});
});
