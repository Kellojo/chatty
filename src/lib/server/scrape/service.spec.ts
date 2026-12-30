import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Db } from '../db/index.js';

const { config } = await import('../config.js');
const { loadCredits } = await import('./service.js');

const db = {} as Db;
const fakeFetch = (status: number) =>
	vi.fn(async () =>
		Response.json({ data: { remainingCredits: 873, planCredits: 1000 } }, { status })
	);

afterEach(() => {
	config.FIRECRAWL_API_KEY = undefined;
	config.FIRECRAWL_API_URL = undefined;
});

describe('loadCredits', () => {
	it('shares one request for a minute, per key', async () => {
		config.FIRECRAWL_API_KEY = 'key-a';
		const impl = fakeFetch(200);
		const [first] = await Promise.all([loadCredits(db, impl, 0), loadCredits(db, impl, 59_000)]);
		expect(first).toMatchObject({ remaining: 873, plan: 1000 });
		expect(impl).toHaveBeenCalledTimes(1);
		await loadCredits(db, impl, 60_000);
		expect(impl).toHaveBeenCalledTimes(2);
		config.FIRECRAWL_API_KEY = 'key-b';
		await loadCredits(db, impl, 60_000);
		expect(impl).toHaveBeenCalledTimes(3);
	});

	it('asks again after a failure', async () => {
		config.FIRECRAWL_API_KEY = 'key-c';
		expect(await loadCredits(db, fakeFetch(500), 0)).toBeNull();
		expect(await loadCredits(db, fakeFetch(200), 1)).toMatchObject({ remaining: 873 });
	});

	it('has no balance for a self-hosted instance', async () => {
		config.FIRECRAWL_API_KEY = 'key-d';
		config.FIRECRAWL_API_URL = 'http://firecrawl:3002';
		const impl = fakeFetch(200);
		expect(await loadCredits(db, impl, 0)).toBeNull();
		expect(impl).not.toHaveBeenCalled();
	});
});
