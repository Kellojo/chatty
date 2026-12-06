import { requireAdmin } from '$lib/server/auth/guards.js';
import { getDb } from '$lib/server/db/index.js';
import { listProviders, toPublic } from '$lib/server/db/repo/providers.js';
import { balanceProviders, loadOpenRouterBalances } from '$lib/server/llm/openrouterCredits.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => {
	requireAdmin(locals);
	const rows = listProviders(getDb());
	return {
		providers: rows.map(toPublic),
		/** Rows that get a balance, so they can hold its place while it loads. */
		balanceIds: balanceProviders(rows).map((p) => p.id),
		// Streamed: the list renders right away and balances fill in when OpenRouter answers.
		balances: loadOpenRouterBalances(rows)
	};
};
