import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

vi.resetModules();
process.env.DATABASE_PATH = ':memory:';
process.env.APP_SECRET = 'test-secret-test-secret';

const { t3OpenBinary } = await import('$lib/server/t3/client.js');
let base = '';
// Everything but T3's signing is real: the bytes are streamed from an HTTP server.
vi.doMock('$lib/server/t3/files.js', () => ({
	openCodingFile: (_db: unknown, _user: string, _id: string, _path: string, range: string | null) =>
		t3OpenBinary(base, 'token', '/api/assets/sig/file', range)
}));
vi.doMock('$lib/server/db/index.js', () => ({ getDb: () => ({}) }));
const { GET } = await import('./+server.js');

const CONTENT = '0123456789';
const server = http.createServer((req, res) => {
	const m = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range ?? '');
	const common = { 'content-type': 'application/octet-stream', 'accept-ranges': 'bytes' };
	if (m && Number(m[1]) >= CONTENT.length) {
		res.writeHead(416, { ...common, 'content-range': `bytes */${CONTENT.length}` }).end();
		return;
	}
	const body = m ? CONTENT.slice(Number(m[1]), Number(m[2]) + 1) : CONTENT;
	res
		.writeHead(m ? 206 : 200, {
			...common,
			'content-length': body.length,
			...(m ? { 'content-range': `bytes ${m[1]}-${m[2]}/${CONTENT.length}` } : {})
		})
		.end(body);
});
beforeAll(async () => {
	await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
	base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => void server.close());

const get = (path: string, headers: Record<string, string> = {}, extra = '') => {
	const url = new URL(`http://local/raw?path=${encodeURIComponent(path)}${extra}`);
	return GET({
		locals: { user: { id: 'u1' } },
		params: { id: 'c1' },
		url,
		request: new Request(url, { headers })
	} as unknown as Parameters<typeof GET>[0]) as Promise<Response>;
};

describe('raw coding file route', () => {
	it('serves the byte range a video player asks for', async () => {
		const res = await get(String.raw`C:\out\clip.mp4`, { range: 'bytes=0-1' });
		expect(res.status).toBe(206);
		expect(res.headers.get('content-type')).toBe('video/mp4');
		expect(res.headers.get('content-range')).toBe('bytes 0-1/10');
		expect(res.headers.get('content-length')).toBe('2');
		expect(res.headers.get('accept-ranges')).toBe('bytes');
		expect(res.headers.get('content-disposition')).toMatch(/^inline; filename="clip\.mp4"/);
		expect(await res.text()).toBe('01');
	});

	it('serves the whole file, and passes on a range outside it', async () => {
		expect(await (await get('/out/clip.mp4')).text()).toBe(CONTENT);
		const res = await get('/out/clip.mp4', { range: 'bytes=50-60' });
		expect(res.status).toBe(416);
		expect(res.headers.get('content-range')).toBe('bytes */10');
	});

	it('only ever downloads types the viewer does not show, and media when asked', async () => {
		const page = await get('/out/page.html');
		expect(page.headers.get('content-type')).toBe('application/octet-stream');
		expect(page.headers.get('content-disposition')).toMatch(/^attachment/);
		const video = await get('/out/clip.mp4', {}, '&download=1');
		expect(video.headers.get('content-disposition')).toMatch(/^attachment/);
	});
});
