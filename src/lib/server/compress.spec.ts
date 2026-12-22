import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { compressResponse, pickEncoding } from './compress.js';

const request = (accept = 'gzip, deflate, br', method = 'GET') =>
	new Request('http://localhost/', { method, headers: { 'accept-encoding': accept } });

const page = 'hello world '.repeat(500);
const response = (headers: Record<string, string> = {}, body: BodyInit = page) =>
	new Response(body, {
		headers: { 'content-type': 'text/html', 'content-length': String(page.length), ...headers }
	});

describe('pickEncoding', () => {
	it('prefers brotli, then gzip, and respects q=0', () => {
		expect(pickEncoding('gzip, br')).toBe('br');
		expect(pickEncoding('gzip;q=1.0, br;q=0')).toBe('gzip');
		expect(pickEncoding('identity')).toBeNull();
		expect(pickEncoding(null)).toBeNull();
	});
});

describe('compressResponse', () => {
	it('compresses pages with brotli and keeps the other headers', async () => {
		const res = await compressResponse(request(), response({ etag: '"abc"', 'x-test': '1' }));
		const body = Buffer.from(await res.arrayBuffer());
		expect(res.headers.get('content-encoding')).toBe('br');
		expect(res.headers.get('content-length')).toBe(String(body.length));
		expect(res.headers.get('etag')).toBe('W/"abc"');
		expect(res.headers.get('vary')).toBe('accept-encoding');
		expect(res.headers.get('x-test')).toBe('1');
		expect(brotliDecompressSync(body).toString()).toBe(page);
	});

	it('falls back to gzip', async () => {
		const res = await compressResponse(request('gzip'), response());
		expect(gunzipSync(Buffer.from(await res.arrayBuffer())).toString()).toBe(page);
	});

	it('keeps every cookie', async () => {
		const original = response();
		original.headers.append('set-cookie', 'a=1');
		original.headers.append('set-cookie', 'b=2');
		const res = await compressResponse(request(), original);
		expect(res.headers.getSetCookie()).toEqual(['a=1', 'b=2']);
	});

	it.each([
		['an event stream', response({ 'content-type': 'text/event-stream' })],
		['a body of unknown length', new Response(page, { headers: { 'content-type': 'text/html' } })],
		['an image', response({ 'content-type': 'image/png' })],
		['an encoded body', response({ 'content-encoding': 'gzip' })],
		['no-transform', response({ 'cache-control': 'no-transform' })],
		['a tiny body', response({ 'content-length': '20' })]
	])('leaves %s alone', async (_, original) => {
		expect(await compressResponse(request(), original)).toBe(original);
	});
});
