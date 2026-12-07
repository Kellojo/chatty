import { describe, expect, it, vi } from 'vitest';
import type { ProviderRow } from '../db/repo/providers.js';
import { isOpenRouter } from './openrouter.js';
import { fetchOpenRouterBalance, loadOpenRouterBalances } from './openrouterCredits.js';

// Keys are stored encrypted; the tests store them in the clear.
vi.mock('../crypto.js', () => ({ decryptSecret: (s: string) => s }));

const BASE = 'https://openrouter.ai/api/v1/';
const CREDITS = 'https://openrouter.ai/api/v1/credits';
const KEY = 'https://openrouter.ai/api/v1/key';

function fakeFetch(routes: Record<string, [number, unknown] | Error>) {
	const calls: { url: string; auth: string | null }[] = [];
	const impl = (async (input: RequestInfo | URL, init?: RequestInit) => {
		const url = String(input);
		calls.push({ url, auth: new Headers(init?.headers).get('authorization') });
		const route = routes[url] ?? [404, {}];
		if (route instanceof Error) throw route;
		return Response.json(route[1], { status: route[0] });
	}) as typeof fetch;
	return { impl, calls };
}

describe('isOpenRouter', () => {
	it('matches OpenRouter base URLs only', () => {
		expect(isOpenRouter({ type: 'openai-compatible', base_url: BASE })).toBe(true);
		expect(isOpenRouter({ type: 'openai-compatible', base_url: 'https://api.openai.com/v1' })).toBe(
			false
		);
		expect(isOpenRouter({ type: 'anthropic', base_url: null })).toBe(false);
	});
});

describe('fetchOpenRouterBalance', () => {
	it('reads the account balance from /credits', async () => {
		const { impl, calls } = fakeFetch({
			[CREDITS]: [200, { data: { total_credits: 25, total_usage: 7.5 } }]
		});
		expect(await fetchOpenRouterBalance(BASE, 'sk-or', {}, impl)).toEqual({
			scope: 'account',
			remaining: 17.5
		});
		// Both are asked at once; the account balance wins when it's readable.
		expect(calls).toEqual([
			{ url: CREDITS, auth: 'Bearer sk-or' },
			{ url: KEY, auth: 'Bearer sk-or' }
		]);
	});

	it('clamps an overdrawn account to zero', async () => {
		const { impl } = fakeFetch({
			[CREDITS]: [200, { data: { total_credits: 5, total_usage: 6 } }]
		});
		expect(await fetchOpenRouterBalance(BASE, 'k', {}, impl)).toEqual({
			scope: 'account',
			remaining: 0
		});
	});

	it.each([
		['refused', [403, {}] as [number, unknown]],
		['failing', [502, {}] as [number, unknown]],
		['malformed', [200, { data: { total_credits: 'lots' } }] as [number, unknown]]
	])("falls back to the key's limit when /credits is %s", async (_, credits) => {
		const { impl } = fakeFetch({
			[CREDITS]: credits,
			[KEY]: [200, { data: { limit: 10, limit_remaining: 4, usage: 6 } }]
		});
		expect(await fetchOpenRouterBalance(BASE, 'k', {}, impl)).toEqual({
			scope: 'key',
			remaining: 4,
			used: 6
		});
	});

	it('reports usage for a key with no limit', async () => {
		const { impl } = fakeFetch({
			[CREDITS]: [401, {}],
			[KEY]: [200, { data: { limit: null, limit_remaining: null, usage: 2.5 } }]
		});
		expect(await fetchOpenRouterBalance(BASE, 'k', {}, impl)).toEqual({
			scope: 'key',
			remaining: null,
			used: 2.5
		});
	});

	it('names a rate limit as such', async () => {
		const { impl } = fakeFetch({ [CREDITS]: [429, {}], [KEY]: [429, {}] });
		expect(await fetchOpenRouterBalance(BASE, 'k', {}, impl)).toEqual({
			scope: 'error',
			message: 'rate limited',
			keyProblem: false
		});
	});

	it('says why when neither endpoint answers', async () => {
		const rejected = fakeFetch({ [CREDITS]: [401, {}], [KEY]: [401, {}] });
		expect(await fetchOpenRouterBalance(BASE, 'k', {}, rejected.impl)).toEqual({
			scope: 'error',
			message: 'key rejected',
			keyProblem: true
		});
		const offline = fakeFetch({ [CREDITS]: new Error('down'), [KEY]: new Error('down') });
		expect(await fetchOpenRouterBalance(BASE, 'k', {}, offline.impl)).toEqual({
			scope: 'error',
			message: 'unreachable',
			keyProblem: false
		});
	});
});

describe('loadOpenRouterBalances', () => {
	const row = (over: Partial<ProviderRow> = {}): ProviderRow => ({
		id: 'or',
		name: 'OpenRouter',
		type: 'openai-compatible',
		base_url: BASE,
		api_key_enc: 'k',
		enabled: 1,
		allow_private: 0,
		created_at: 0,
		...over
	});
	const credits = (total: number) =>
		fakeFetch({ [CREDITS]: [200, { data: { total_credits: total, total_usage: 0 } }] });

	it('skips providers that are disabled, keyless or not OpenRouter', async () => {
		const { impl, calls } = credits(1);
		const rows = [
			row({ id: 'off', enabled: 0 }),
			row({ id: 'nokey', api_key_enc: null }),
			row({ id: 'other', base_url: 'https://api.openai.com/v1' })
		];
		expect(await loadOpenRouterBalances(rows, impl, 0)).toEqual({});
		expect(calls).toEqual([]);
	});

	it('reuses a balance for a minute, and asks again after', async () => {
		const p = row({ id: 'cached' });
		expect(await loadOpenRouterBalances([p], credits(10).impl, 1_000)).toEqual({
			cached: { scope: 'account', remaining: 10 }
		});
		expect(await loadOpenRouterBalances([p], credits(20).impl, 60_999)).toEqual({
			cached: { scope: 'account', remaining: 10 }
		});
		expect(await loadOpenRouterBalances([p], credits(30).impl, 61_000)).toEqual({
			cached: { scope: 'account', remaining: 30 }
		});
	});

	it('shares one request between page loads that overlap', async () => {
		const { impl, calls } = credits(7);
		const p = row({ id: 'shared' });
		const [a, b] = await Promise.all([
			loadOpenRouterBalances([p], impl, 0),
			loadOpenRouterBalances([p], impl, 0)
		]);
		expect(a).toEqual(b);
		expect(calls.map((c) => c.url)).toEqual([CREDITS, KEY]);
	});

	it('forgets a provider once it is gone', async () => {
		const p = row({ id: 'gone' });
		await loadOpenRouterBalances([p], credits(10).impl, 0);
		await loadOpenRouterBalances([], credits(0).impl, 1);
		expect(await loadOpenRouterBalances([p], credits(20).impl, 2)).toEqual({
			gone: { scope: 'account', remaining: 20 }
		});
	});

	it('asks again at once when the key changes, and never caches a failure', async () => {
		const p = row({ id: 'changed' });
		await loadOpenRouterBalances([p], credits(10).impl, 0);
		expect(
			await loadOpenRouterBalances([{ ...p, api_key_enc: 'k2' }], credits(20).impl, 1)
		).toEqual({ changed: { scope: 'account', remaining: 20 } });

		const down = fakeFetch({ [CREDITS]: new Error('down'), [KEY]: new Error('down') });
		const failing = row({ id: 'failing' });
		expect((await loadOpenRouterBalances([failing], down.impl, 0)).failing.scope).toBe('error');
		expect(await loadOpenRouterBalances([failing], credits(5).impl, 1)).toEqual({
			failing: { scope: 'account', remaining: 5 }
		});
	});
});
