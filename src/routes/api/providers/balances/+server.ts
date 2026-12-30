import { json } from '@sveltejs/kit';
import { requireAdmin } from '$lib/server/auth/guards.js';
import { getDb } from '$lib/server/db/index.js';
import { listProviders } from '$lib/server/db/repo/providers.js';
import { loadOpenRouterBalances } from '$lib/server/llm/openrouterCredits.js';
import { loadCredits } from '$lib/server/scrape/service.js';
import { getSearchStatus, type KeyProviderId } from '$lib/server/websearch/service.js';
import { PROVIDER_NAMES } from '$lib/server/websearch/providers.js';
import type { ProviderBudget, ServiceStatus } from '$lib/components/app/usage/usage.js';
import type { Db } from '$lib/server/db/index.js';
import type { RequestHandler } from './$types';

/** What a search provider's last answer said: its credits are used up, or searches left. */
function searchService(db: Db, service: KeyProviderId): ServiceStatus[] {
	const status = getSearchStatus(db, service);
	// Short for the sidebar's card, where the amount already says "searches".
	const name = service === 'brave' ? 'Brave' : PROVIDER_NAMES[service];
	if (status?.spent) return [{ service, name, spent: status.spent }];
	if (!status?.quota) return [];
	const { limit, remaining, resetsAt } = status.quota;
	// The reset is counted in whole seconds from the answer; keep it from landing a day early.
	const periodEnd = new Date(Math.round(resetsAt / 60_000) * 60_000).toISOString();
	return [{ service, name, unit: 'search', remaining, plan: limit, periodEnd }];
}

/**
 * What's left on each OpenRouter provider and of Firecrawl's credits, for the admin sidebar.
 * Perplexity and Brave Search have no endpoint for their balance, so they only show up when
 * a search said something about it.
 * Balances that can't be read, and keys without a spending limit, are left out.
 */
export const GET: RequestHandler = async ({ locals }) => {
	requireAdmin(locals);
	const db = getDb();
	const providers = listProviders(db);
	const [balances, firecrawl] = await Promise.all([
		loadOpenRouterBalances(providers),
		loadCredits(db)
	]);
	const budgets: ProviderBudget[] = providers.flatMap((p) => {
		const b = balances[p.id];
		if (!b || b.scope === 'error' || b.remaining === null) return [];
		return [{ providerId: p.id, name: p.name, scope: b.scope, remaining: b.remaining }];
	});
	const services: ServiceStatus[] = [
		...(firecrawl
			? [
					{
						service: 'firecrawl' as const,
						name: 'Firecrawl',
						unit: 'credit' as const,
						...firecrawl
					}
				]
			: []),
		...searchService(db, 'brave'),
		...searchService(db, 'perplexity')
	];
	return json({ budgets, services });
};
