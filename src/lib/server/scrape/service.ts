import dns from 'node:dns/promises';
import net from 'node:net';
import { config } from '../config.js';
import { decryptSecret, encryptSecret } from '../crypto.js';
import type { Db } from '../db/index.js';
import { deleteSetting, getSetting, setSetting } from '../db/repo/settings.js';
import { createLogger } from '../logger.js';
import { isBlockedAddress } from '../net/safeFetch.js';
import { hasCredentials } from './detect.js';
import {
	creditUsage,
	FIRECRAWL_CLOUD_URL,
	FirecrawlError,
	scrape,
	type Credits,
	type FetchImpl,
	type Rendered,
	type RenderKind
} from './firecrawl.js';

const log = createLogger('scrape');

const KEY_SETTING = 'scrape.firecrawl.apiKey';

export interface RenderInfo {
	firecrawl: {
		source: 'env' | 'app' | null;
		/** Last four characters of the key. */
		hint: string | null;
		/** A self-hosted instance from FIRECRAWL_API_URL; null for Firecrawl's cloud. */
		selfHosted: string | null;
	};
}

// ── Key ──────────────────────────────────────────────────────────────────────

function storedKey(db: Db): string | null {
	const blob = getSetting<string>(db, KEY_SETTING);
	if (!blob) return null;
	try {
		return decryptSecret(blob);
	} catch {
		log.warn('Stored Firecrawl key could not be decrypted (APP_SECRET changed?)');
		return null;
	}
}

/** The env var wins, so Docker setups can pin the key; otherwise the one saved in the app. */
export function getFirecrawlKey(db: Db): string | null {
	return config.FIRECRAWL_API_KEY ?? storedKey(db);
}

const baseUrl = () => config.FIRECRAWL_API_URL ?? FIRECRAWL_CLOUD_URL;

/** A self-hosted instance may run without keys; the cloud always needs one. */
export function isRenderingConfigured(db: Db): boolean {
	return !!getFirecrawlKey(db) || !!config.FIRECRAWL_API_URL;
}

export function getRenderInfo(db: Db): RenderInfo {
	const key = getFirecrawlKey(db);
	return {
		firecrawl: {
			source: config.FIRECRAWL_API_KEY ? 'env' : storedKey(db) ? 'app' : null,
			hint: key ? key.slice(-4) : null,
			selfHosted: config.FIRECRAWL_API_URL ?? null
		}
	};
}

/** How long a balance is reused: the sidebar asks for it after every burst of requests. */
const CREDITS_CACHE_MS = 60_000;
let creditsCache: { key: string; at: number; promise: Promise<Credits | null> } | null = null;

/**
 * Credits left this billing period; null when not configured, self-hosted or unreachable.
 * Shared for a minute, also by callers that arrive while the request is still out. Failures
 * aren't kept, so the next call asks again.
 */
export function loadCredits(
	db: Db,
	fetchImpl: FetchImpl = fetch,
	now = Date.now()
): Promise<Credits | null> {
	const key = getFirecrawlKey(db);
	if (!key || config.FIRECRAWL_API_URL) return Promise.resolve(null);
	if (creditsCache?.key === key && now - creditsCache.at < CREDITS_CACHE_MS) {
		return creditsCache.promise;
	}
	const promise = creditUsage(
		baseUrl(),
		key,
		{ signal: AbortSignal.timeout(5000) },
		fetchImpl
	).catch((e: unknown) => {
		if (creditsCache?.promise === promise) creditsCache = null;
		log.warn('Loading Firecrawl credits failed:', {
			error: e instanceof Error ? e.message : String(e)
		});
		return null;
	});
	creditsCache = { key, at: now, promise };
	return promise;
}

/** Saves the key, encrypted, once Firecrawl accepts it (a credit check, which costs nothing). */
export async function saveFirecrawlKey(
	db: Db,
	apiKey: string,
	fetchImpl: FetchImpl = fetch
): Promise<void> {
	try {
		await creditUsage(baseUrl(), apiKey, { signal: AbortSignal.timeout(10_000) }, fetchImpl);
	} catch (e) {
		throw new Error(`${e instanceof Error ? e.message : String(e)}.`, { cause: e });
	}
	setSetting(db, KEY_SETTING, encryptSecret(apiKey));
	cache.clear();
}

export function clearFirecrawlKey(db: Db): void {
	deleteSetting(db, KEY_SETTING);
	cache.clear();
}

// ── Rendering ────────────────────────────────────────────────────────────────

/**
 * Rendered pages by kind and URL, so paging through a long page with `start_index`,
 * or asking for it again soon after, doesn't cost another credit.
 */
const cache = new Map<string, { value: Rendered; expiresAt: number }>();
const CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_CACHED = 50;

/** Hosts a third-party renderer may be sent: names and addresses that resolve publicly. */
async function isPublicHost(hostname: string): Promise<boolean> {
	const host = hostname.replace(/^\[|\]$/g, '');
	if (net.isIP(host)) return !isBlockedAddress(host);
	try {
		const addresses = await dns.lookup(host, { all: true });
		return addresses.length > 0 && addresses.every((a) => !isBlockedAddress(a.address));
	} catch {
		return false;
	}
}

/**
 * Why a URL may not go to Firecrawl, or null when it may: private hosts and URLs with
 * credentials stay on this server, whatever ALLOW_PRIVATE_NETWORK_FETCH allows `fetch`.
 */
export async function renderRefusal(raw: string): Promise<string | null> {
	if (!URL.canParse(raw)) return 'not a valid URL';
	const url = new URL(raw);
	if (url.protocol !== 'http:' && url.protocol !== 'https:') return 'only http(s) pages render';
	if (hasCredentials(url)) return 'the URL carries credentials, so it is not sent to Firecrawl';
	// A self-hosted instance runs on the user's own network, so private hosts may go to it.
	if (!config.FIRECRAWL_API_URL && !(await isPublicHost(url.hostname))) {
		return 'the host is not public, so it is not sent to Firecrawl';
	}
	return null;
}

/**
 * The page rendered by Firecrawl: raw HTML from its browser for pages, markdown for
 * documents. Throws FirecrawlError when it fails; callers fall back to what they have.
 */
export async function renderPage(
	db: Db,
	url: string,
	kind: RenderKind,
	opts: { signal?: AbortSignal } = {},
	fetchImpl: FetchImpl = fetch,
	now = Date.now()
): Promise<Rendered> {
	const id = `${kind}:${url}`;
	const hit = cache.get(id);
	if (hit && hit.expiresAt > now) return hit.value;
	if (hit) cache.delete(id);
	if (!isRenderingConfigured(db)) throw new FirecrawlError('Firecrawl is not set up');
	const value = await scrape(baseUrl(), getFirecrawlKey(db), url, kind, opts, fetchImpl);
	if (cache.size >= MAX_CACHED) cache.delete(cache.keys().next().value!);
	cache.set(id, { value, expiresAt: now + CACHE_TTL_MS });
	return value;
}

/** For tests: forget rendered pages. */
export function resetRenderCache(): void {
	cache.clear();
}
