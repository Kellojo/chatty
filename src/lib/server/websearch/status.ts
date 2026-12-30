// What Brave Search and Perplexity last said about their credits. Neither has an endpoint to
// ask for a balance, so this is read from the answers to real searches and kept in memory:
// after a restart, the next search fills it in again.

import type { ProviderId } from './providers.js';

type PaidProvider = Exclude<ProviderId, 'searxng'>;

/** Searches left this month, on plans with a monthly limit. */
export interface SearchQuota {
	limit: number;
	remaining: number;
	/** When the month's quota starts over (ms). */
	resetsAt: number;
}

/** Why searches stopped working until the admin pays, raises the limit or the month ends. */
export type SpentReason = 'credits' | 'monthly limit';

export interface SearchStatus {
	spent: SpentReason | null;
	quota: SearchQuota | null;
}

/** By provider and key, so a replaced key starts fresh and testing a new one changes nothing. */
const statuses = new Map<string, SearchStatus>();
const id = (provider: PaidProvider, apiKey: string) => `${provider}:${apiKey}`;

export function recordSearchStatus(
	provider: PaidProvider,
	apiKey: string,
	status: Partial<SearchStatus> = {}
): void {
	statuses.set(id(provider, apiKey), { spent: null, quota: null, ...status });
}

/** The last status seen with this key; null before its first search and once its month is over. */
export function searchStatus(
	provider: PaidProvider,
	apiKey: string,
	now = Date.now()
): SearchStatus | null {
	const status = statuses.get(id(provider, apiKey));
	return !status || (status.quota && status.quota.resetsAt <= now) ? null : status;
}

/**
 * Brave's rate limit headers list the per-second limit first, then the monthly one:
 * `X-RateLimit-Limit: 50, 2000`. A monthly limit of 0 means the plan has none.
 */
export function braveQuota(headers: Headers, now = Date.now()): SearchQuota | null {
	const monthly = (name: string) => {
		const value = headers.get(`x-ratelimit-${name}`)?.split(',')[1]?.trim();
		return value ? Number(value) : NaN;
	};
	const [limit, remaining, reset] = [monthly('limit'), monthly('remaining'), monthly('reset')];
	if (![limit, remaining, reset].every(Number.isFinite) || limit <= 0) return null;
	return { limit, remaining: Math.max(0, remaining), resetsAt: now + reset * 1000 };
}
