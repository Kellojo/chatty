import { describe, expect, it, vi } from 'vitest';
import { isHttpError } from '@sveltejs/kit';

const providers = [
	{ id: 'or-account', name: 'OpenRouter' },
	{ id: 'or-key', name: 'OpenRouter (team key)' },
	{ id: 'or-unlimited', name: 'OpenRouter (no limit)' },
	{ id: 'or-broken', name: 'OpenRouter (bad key)' },
	{ id: 'openai', name: 'OpenAI' }
];

vi.mock('$lib/server/db/index.js', () => ({ getDb: () => ({}) }));
vi.mock('$lib/server/db/repo/providers.js', () => ({ listProviders: () => providers }));
vi.mock('$lib/server/llm/openrouterCredits.js', () => ({
	loadOpenRouterBalances: async () => ({
		'or-account': { scope: 'account', remaining: 12.5 },
		'or-key': { scope: 'key', remaining: 0.4, used: 9.6 },
		'or-unlimited': { scope: 'key', remaining: null, used: 3 },
		'or-broken': { scope: 'error', message: 'key rejected', keyProblem: true }
	})
}));

const { GET } = await import('./+server.js');

const call = (role: string) =>
	GET({ locals: { user: { id: 'u1', role }, session: null } } as never) as Promise<Response>;

describe('GET /api/providers/balances', () => {
	it('lists the readable budgets with a known remaining amount', async () => {
		const res = await call('admin');
		expect(await res.json()).toEqual({
			budgets: [
				{ providerId: 'or-account', name: 'OpenRouter', scope: 'account', remaining: 12.5 },
				{ providerId: 'or-key', name: 'OpenRouter (team key)', scope: 'key', remaining: 0.4 }
			]
		});
	});

	it('is admin-only', async () => {
		const err = await call('user').catch((e: unknown) => e);
		expect(isHttpError(err) && err.status).toBe(403);
	});
});
