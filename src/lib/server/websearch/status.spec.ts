import { describe, expect, it } from 'vitest';
import { searchBrave, searchPerplexity } from './providers.js';
import { braveQuota, searchStatus } from './status.js';

const HEADERS = {
	'x-ratelimit-limit': '50, 2000',
	'x-ratelimit-remaining': '49, 1240',
	'x-ratelimit-reset': '1, 3600'
};
const reply = (status: number, body: unknown = {}, headers: Record<string, string> = {}) =>
	(async () => Response.json(body, { status, headers })) as unknown as typeof fetch;
const brave = (key: string, impl: typeof fetch) =>
	searchBrave(key, 'q', { limit: 1 }, impl).catch((e: Error) => e.message);
const perplexity = (key: string, impl: typeof fetch) =>
	searchPerplexity(key, 'q', { limit: 1 }, impl).catch((e: Error) => e.message);

describe('braveQuota', () => {
	it('reads the monthly limit, and nothing on plans without one', () => {
		expect(braveQuota(new Headers(HEADERS), 0)).toEqual({
			limit: 2000,
			remaining: 1240,
			resetsAt: 3_600_000
		});
		const unlimited = {
			...HEADERS,
			'x-ratelimit-limit': '50, 0',
			'x-ratelimit-remaining': '49, 0'
		};
		expect(braveQuota(new Headers(unlimited))).toBeNull();
		expect(braveQuota(new Headers({ 'x-ratelimit-limit': '50' }))).toBeNull();
		expect(braveQuota(new Headers())).toBeNull();
	});
});

describe('Brave status', () => {
	it('keeps the searches left until the month ends', async () => {
		await brave('b1', reply(200, {}, HEADERS));
		expect(searchStatus('brave', 'b1')).toMatchObject({ spent: null, quota: { remaining: 1240 } });
		expect(searchStatus('brave', 'b1', Date.now() + 3_700_000)).toBeNull();
		expect(searchStatus('brave', 'other')).toBeNull();
	});

	it('notices spent credits and limits, until a search works again', async () => {
		const error = (code: string) => ({ error: { code } });
		expect(await brave('b2', reply(402, error('CREDIT_EXHAUSTED')))).toMatch(/credits are used up/);
		expect(searchStatus('brave', 'b2')?.spent).toBe('credits');
		await brave('b2', reply(402, error('USAGE_LIMIT_EXCEEDED')));
		expect(searchStatus('brave', 'b2')?.spent).toBe('monthly limit');
		await brave('b2', reply(200));
		expect(searchStatus('brave', 'b2')?.spent).toBeNull();
		await brave('b2', reply(429, error('QUOTA_LIMITED')));
		expect(searchStatus('brave', 'b2')?.spent).toBe('monthly limit');
	});

	it('ignores the per-second limit, outages and rejected keys', async () => {
		await brave('b3', reply(429, { error: { code: 'RATE_LIMITED' } }));
		await brave('b3', reply(500));
		await brave('b3', reply(401));
		expect(searchStatus('brave', 'b3')).toBeNull();
	});
});

describe('Perplexity status', () => {
	it('tells spent credits from a rejected key', async () => {
		const quota = { error: { type: 'insufficient_quota', message: 'You exceeded your quota' } };
		expect(await perplexity('p1', reply(401, quota))).toMatch(/credits are used up/);
		expect(searchStatus('perplexity', 'p1')?.spent).toBe('credits');
		await perplexity('p1', reply(200, { results: [] }));
		expect(searchStatus('perplexity', 'p1')?.spent).toBeNull();
		await perplexity('p1', reply(402));
		expect(searchStatus('perplexity', 'p1')?.spent).toBe('credits');

		const invalid = { error: { type: 'invalid_api_key', message: 'Invalid API key' } };
		expect(await perplexity('p2', reply(401, invalid))).toMatch(/rejected the API key/);
		expect(searchStatus('perplexity', 'p2')).toBeNull();
	});
});
