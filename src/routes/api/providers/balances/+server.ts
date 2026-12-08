import { json } from '@sveltejs/kit';
import { requireAdmin } from '$lib/server/auth/guards.js';
import { getDb } from '$lib/server/db/index.js';
import { listProviders } from '$lib/server/db/repo/providers.js';
import { loadOpenRouterBalances } from '$lib/server/llm/openrouterCredits.js';
import type { ProviderBudget } from '$lib/components/app/usage/usage.js';
import type { RequestHandler } from './$types';

/**
 * What's left to spend on each OpenRouter provider, for the admin sidebar's Usage item.
 * Balances that can't be read, and keys without a spending limit, are left out.
 */
export const GET: RequestHandler = async ({ locals }) => {
	requireAdmin(locals);
	const providers = listProviders(getDb());
	const balances = await loadOpenRouterBalances(providers);
	const budgets: ProviderBudget[] = providers.flatMap((p) => {
		const b = balances[p.id];
		if (!b || b.scope === 'error' || b.remaining === null) return [];
		return [{ providerId: p.id, name: p.name, scope: b.scope, remaining: b.remaining }];
	});
	return json({ budgets });
};
