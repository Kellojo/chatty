// OpenRouter's prepaid balance (https://openrouter.ai/docs/api-reference/get-credits),
// shown next to the provider in Settings → Providers.

import { decryptSecret } from '../crypto.js';
import type { ProviderRow } from '../db/repo/providers.js';
import { createLogger } from '../logger.js';
import { isOpenRouter } from './openrouter.js';

const log = createLogger('openrouter');

type FetchImpl = typeof fetch;
type Json = Record<string, unknown>;

export type OpenRouterBalance =
	/** Credits bought minus credits used, account-wide. */
	| { scope: 'account'; remaining: number }
	/** Only the key itself is readable: what's left of its spending limit, null when it has none. */
	| { scope: 'key'; remaining: number | null; used: number }
	/**
	 * Neither endpoint answered usefully. `message` says why, in a few words for the row;
	 * `keyProblem` tells a key the admin must fix from a hiccup that passes on its own.
	 */
	| { scope: 'error'; message: string; keyProblem: boolean };

type Failure = Extract<OpenRouterBalance, { scope: 'error' }>;
const failure = (message: string, keyProblem = false): Failure => ({
	scope: 'error',
	message,
	keyProblem
});

/** How long a balance is reused, so moving around Settings doesn't ask OpenRouter every time. */
const CACHE_MS = 60_000;
const cache = new Map<
	string,
	{ signature: string; at: number; promise: Promise<OpenRouterBalance> }
>();
const REQUEST_TIMEOUT_MS = 5000;

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** The response's `data` object, or why there isn't one. */
async function getData(
	url: string,
	apiKey: string,
	signal: AbortSignal,
	fetchImpl: FetchImpl
): Promise<{ data: Json } | Failure> {
	try {
		const res = await fetchImpl(url, { headers: { authorization: `Bearer ${apiKey}` }, signal });
		if (res.status === 401 || res.status === 403) return failure('key rejected', true);
		if (res.status === 429) return failure('rate limited');
		if (!res.ok) return failure(`error ${res.status}`);
		const data = ((await res.json().catch(() => null)) as { data?: unknown } | null)?.data;
		return data && typeof data === 'object' ? { data: data as Json } : failure('unexpected reply');
	} catch {
		return failure(signal.aborted ? 'timed out' : 'unreachable');
	}
}

/**
 * The account's balance from `/credits`. When that can't be read (some keys may not read the
 * account, or the endpoint fails), falls back to `/key`, which every key can read and which
 * knows the key's own spending limit. Both are asked at once, so the wait is one request long.
 */
export async function fetchOpenRouterBalance(
	baseUrl: string,
	apiKey: string,
	opts: { signal?: AbortSignal } = {},
	fetchImpl: FetchImpl = fetch
): Promise<OpenRouterBalance> {
	const base = baseUrl.replace(/\/$/, '');
	const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
	const signal = opts.signal ? AbortSignal.any([opts.signal, timeout]) : timeout;

	const [credits, key] = await Promise.all([
		getData(`${base}/credits`, apiKey, signal, fetchImpl),
		getData(`${base}/key`, apiKey, signal, fetchImpl)
	]);
	if ('data' in credits) {
		const total = num(credits.data.total_credits);
		const used = num(credits.data.total_usage);
		if (total !== null && used !== null) {
			return { scope: 'account', remaining: Math.max(0, total - used) };
		}
	}

	if (!('data' in key)) return key;
	const left = num(key.data.limit_remaining);
	return {
		scope: 'key',
		remaining: left === null ? null : Math.max(0, left),
		used: num(key.data.usage) ?? 0
	};
}

/** The OpenRouter providers whose balance can be asked for: enabled, with a key. */
export function balanceProviders(providers: ProviderRow[]): ProviderRow[] {
	return providers.filter((p) => p.enabled === 1 && p.api_key_enc && isOpenRouter(p));
}

/**
 * One provider's balance, shared by every page load within a minute, including ones that
 * arrive while the request is still out. A failure is dropped from the cache once it settles,
 * so a fixed key shows its balance on the next load.
 */
function balanceFor(p: ProviderRow, fetchImpl: FetchImpl, now: number): Promise<OpenRouterBalance> {
	const signature = `${p.base_url}|${p.api_key_enc}`;
	const hit = cache.get(p.id);
	if (hit && hit.signature === signature && now - hit.at < CACHE_MS) return hit.promise;

	let apiKey: string;
	try {
		apiKey = decryptSecret(p.api_key_enc!);
	} catch {
		return Promise.resolve(failure('stored key unreadable', true));
	}
	const promise = fetchOpenRouterBalance(p.base_url!, apiKey, {}, fetchImpl).then((balance) => {
		if (balance.scope === 'error') {
			if (cache.get(p.id)?.promise === promise) cache.delete(p.id);
			// A key the admin must fix is worth a warning; an outage passes on its own.
			log[balance.keyProblem ? 'warn' : 'info']('Loading OpenRouter balance failed:', {
				provider: p.name,
				error: balance.message
			});
		}
		return balance;
	});
	cache.set(p.id, { signature, at: now, promise });
	return promise;
}

/** Each OpenRouter provider's balance by provider id, cached for a minute. */
export async function loadOpenRouterBalances(
	providers: ProviderRow[],
	fetchImpl: FetchImpl = fetch,
	now = Date.now()
): Promise<Record<string, OpenRouterBalance>> {
	const wanted = balanceProviders(providers);
	// Forget providers that were deleted or no longer qualify.
	for (const id of cache.keys()) if (!wanted.some((p) => p.id === id)) cache.delete(id);
	const balances = await Promise.all(wanted.map((p) => balanceFor(p, fetchImpl, now)));
	return Object.fromEntries(wanted.map((p, i) => [p.id, balances[i]]));
}
