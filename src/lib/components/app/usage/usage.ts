// Client-safe types and helpers shared by the Usage pages (Overview, Requests,
// Subscriptions) and their server loads.

import type {
	CodingEnvironment,
	CodingResetCredits,
	CodingUsageLimitWindow
} from '$lib/coding-environments.js';
import { formatCost, formatSpend } from '$lib/formats.js';

// ── period ───────────────────────────────────────────────────────────────

export const USAGE_PERIODS = ['7d', '30d', '90d'] as const;
export type UsagePeriod = (typeof USAGE_PERIODS)[number];
export const DEFAULT_USAGE_PERIOD: UsagePeriod = '30d';

export function isUsagePeriod(value: string | null | undefined): value is UsagePeriod {
	return (USAGE_PERIODS as readonly string[]).includes(value ?? '');
}

/** The `?period=` value, falling back to the default for missing/unknown values. */
export function parseUsagePeriod(value: string | null | undefined): UsagePeriod {
	return isUsagePeriod(value) ? value : DEFAULT_USAGE_PERIOD;
}

export function periodDays(period: UsagePeriod): number {
	return Number.parseInt(period, 10);
}

/** Query string carrying the period (empty for the default, so URLs stay clean). */
export function periodQuery(period: UsagePeriod, extra: Record<string, string> = {}): string {
	const params = new URLSearchParams();
	if (period !== DEFAULT_USAGE_PERIOD) params.set('period', period);
	for (const [key, value] of Object.entries(extra)) if (value) params.set(key, value);
	const qs = params.toString();
	return qs ? `?${qs}` : '';
}

/**
 * Every time range the Usage section offers. 7d/30d/90d are the shared `period`; the rest
 * live in `range` (custom dates also in `from`/`to`). Every tab supports all of them.
 */
export const USAGE_RANGES = ['24h', '7d', '30d', '90d', 'all', 'custom'] as const;
export type UsageRange = (typeof USAGE_RANGES)[number];

export function isUsageRange(value: string | null | undefined): value is UsageRange {
	return (USAGE_RANGES as readonly string[]).includes(value ?? '');
}

/** The URL params that carry the time range, so links between tabs keep it. */
export const RANGE_PARAMS = ['period', 'range', 'from', 'to'] as const;

/** The selected range from URL params: an explicit `range`, bare `from`/`to`, else the period. */
export function selectedRange(params: Pick<URLSearchParams, 'get' | 'has'>): UsageRange {
	const range = params.get('range');
	if (isUsageRange(range)) return range;
	if (params.has('from') || params.has('to')) return 'custom';
	return parseUsagePeriod(params.get('period'));
}

/** Query string carrying the range params of `params` (plus `extra`). */
export function rangeQuery(
	params: URLSearchParams | Record<string, string>,
	extra: Record<string, string> = {}
): string {
	const get = (key: string) =>
		params instanceof URLSearchParams ? params.get(key) : (params[key] ?? null);
	const out = new URLSearchParams();
	for (const key of RANGE_PARAMS) {
		const value = get(key);
		if (value) out.set(key, value);
	}
	for (const [key, value] of Object.entries(extra)) if (value) out.set(key, value);
	const qs = out.toString();
	return qs ? `?${qs}` : '';
}

// ── colors ───────────────────────────────────────────────────────────────

// Color follows the entity, never its rank. Order validated for CVD separation
// against the app's chart tokens (blue / orange / purple / teal adjacent pairs).
const SUBSCRIPTION_COLORS: Record<string, string> = {
	codex: 'var(--chart-1)',
	claude: 'var(--chart-3)',
	claudeAgent: 'var(--chart-3)',
	opencode: 'var(--chart-5)',
	cursor: 'var(--chart-4)',
	grok: 'var(--chart-2)'
};
const SUBSCRIPTION_OTHER_COLOR = 'var(--chart-other)';

/** Color of a subscription (coding environment) provider such as `claude` or `codex`. */
export function subscriptionColor(provider: string): string {
	return SUBSCRIPTION_COLORS[provider] ?? SUBSCRIPTION_OTHER_COLOR;
}

// Pay-as-you-go providers (Chatty's own) are keyed by their position in settings, so a
// provider keeps its color regardless of spend.
const PAYG_PALETTE = [
	'var(--chart-1)',
	'var(--chart-2)',
	'var(--chart-3)',
	'var(--chart-4)',
	'var(--chart-5)'
];
const PAYG_UNKNOWN_COLOR = 'var(--muted-foreground)';

export function paygColor(slot: number | null): string {
	return slot === null ? PAYG_UNKNOWN_COLOR : PAYG_PALETTE[slot % PAYG_PALETTE.length];
}

/** FNV-1a: a small, stable string hash. */
function hashString(value: string): number {
	let hash = 0x811c9dc5;
	for (let i = 0; i < value.length; i++) {
		hash ^= value.charCodeAt(i);
		hash = Math.imul(hash, 0x01000193);
	}
	return hash >>> 0;
}

/**
 * Fixed color per model, independent of what is currently shown or filtered.
 *
 * Each model's preferred palette slot comes from a hash of its name. Collisions are resolved
 * once over `allModels` (every model the viewer can see, regardless of filters) in hash order,
 * so filtering, the time range or the Everyone/Me scope never repaints a model. A brand-new
 * model can shift models that hash into the same slot, but most keep their color. Once all
 * slots are used they are reused (the palette only has five colors). `Other` is always the
 * neutral color.
 */
// Models get a wider palette than providers: an instance often has more than five, and
// stable-but-colliding hues made neighbouring series indistinguishable.
const MODEL_PALETTE = [
	...PAYG_PALETTE,
	'oklch(0.72 0.17 340)',
	'oklch(0.8 0.15 110)',
	'oklch(0.62 0.13 230)'
];

export function modelColors(models: string[], allModels: string[]): Record<string, string> {
	const size = MODEL_PALETTE.length;
	const universe = [...new Set([...allModels, ...models])].filter((m) => m !== 'Other');
	const ordered = universe
		.map((name) => ({ name, hash: hashString(name) }))
		.sort((a, b) => a.hash - b.hash || a.name.localeCompare(b.name));
	const slotOf = new Map<string, number>();
	let taken = new Set<number>();
	for (const { name, hash } of ordered) {
		if (taken.size === size) taken = new Set();
		let slot = hash % size;
		while (taken.has(slot)) slot = (slot + 1) % size;
		taken.add(slot);
		slotOf.set(name, slot);
	}
	// With more models than colors, slots repeat across the universe. Two series drawn side
	// by side must still differ, so a visible clash moves the later model (by hash) on.
	const used = new Set<number>();
	const visible = [...new Set(models)]
		.filter((m) => m !== 'Other')
		.sort((a, b) => hashString(a) - hashString(b) || a.localeCompare(b));
	for (const m of visible) {
		let slot = slotOf.get(m)!;
		if (used.size < size) while (used.has(slot)) slot = (slot + 1) % size;
		used.add(slot);
		slotOf.set(m, slot);
	}
	const out: Record<string, string> = {};
	for (const m of models) {
		out[m] = m === 'Other' ? SUBSCRIPTION_OTHER_COLOR : MODEL_PALETTE[slotOf.get(m)!];
	}
	return out;
}

// ── dates ────────────────────────────────────────────────────────────────

function dayDate(day: string): Date {
	return new Date(`${day.slice(0, 10)}T00:00:00Z`);
}

/** "Oct 12" for a YYYY-MM-DD day key. */
export function formatDayShort(day: string): string {
	return new Intl.DateTimeFormat(undefined, {
		month: 'short',
		day: 'numeric',
		timeZone: 'UTC'
	}).format(dayDate(day));
}

/** "Sun, Oct 12, 2026" for a YYYY-MM-DD day key. */
export function formatDayLong(day: string): string {
	return new Intl.DateTimeFormat(undefined, {
		weekday: 'short',
		month: 'short',
		day: 'numeric',
		year: 'numeric',
		timeZone: 'UTC'
	}).format(dayDate(day));
}

// ── data shapes ──────────────────────────────────────────────────────────

export type BillingType = 'payg' | 'subscription';

export interface UsageAccount {
	key: string;
	environmentId: string;
	environmentName: string;
	provider: string;
	accountLabel: string;
	accountEmail: string | null;
	accountPlan: string | null;
	checkedAt: number;
	windows: CodingUsageLimitWindow[];
	/** Extra resets the account can redeem; null when the server reports none. */
	resetCredits: { availableCount: number; nextExpiresAt: number | null } | null;
}

/** Subscription usage per provider, priced at API list prices (not billed). */
export interface SubscriptionProvider {
	provider: string;
	tokens: number;
	inputTokens: number;
	cachedInputTokens: number;
	outputTokens: number;
	costUsd: number;
	sessions: number;
	priced: boolean;
	models: {
		model: string;
		tokens: number;
		costUsd: number;
		sessions: number;
		priced: boolean;
	}[];
}

/** Spend through Chatty's own configured providers (billed per token). */
export interface PaygProvider {
	/** Provider id, or `unknown` for requests that never reached a provider. */
	key: string;
	providerId: string | null;
	name: string;
	/** Stable palette slot from the provider's position in settings; null if no longer configured. */
	colorSlot: number | null;
	costUsd: number;
	inputTokens: number;
	outputTokens: number;
	requests: number;
	/** Requests that reported a cost; 0 means none did, so the cost is unknown, not free. */
	pricedRequests: number;
	models: { model: string; costUsd: number; tokens: number; requests: number }[];
}

export interface SubscriptionUsage {
	environments: CodingEnvironment[];
	accounts: UsageAccount[];
	providers: SubscriptionProvider[];
	/** One row per day; `cost`/`tokens` keyed by provider. */
	dailyRows: { day: string; cost: Record<string, number>; tokens: Record<string, number> }[];
	totalValueUsd: number;
	totalTokens: number;
	totalSessions: number;
	/** Some records had no known price, so values are a lower bound. */
	anyUnpriced: boolean;
	/** Why the subscription days differ from the selected range (daily buckets), if they do. */
	note: string | null;
}

export interface PaygUsage {
	providers: PaygProvider[];
	/** One row per day; `cost` and `requests` keyed by provider key. */
	dailyRows: { day: string; cost: Record<string, number>; requests: Record<string, number> }[];
	totalCostUsd: number;
	totalTokens: number;
	totalRequests: number;
	pricedRequests: number;
	/** The equally long range before this one; null for "all time". */
	previous: { costUsd: number; requests: number; pricedRequests: number } | null;
	/** The chart shows only the most recent days of a longer range. */
	chartCapped: boolean;
}

/**
 * Billed pay-as-you-go cost, the same way everywhere (Overview, request log, detail): a real
 * amount when the request(s) reported a cost, "—" when none did (no known price, which is
 * not the same as free).
 */
export function formatBilled(
	costUsd: number | null,
	{ pricedRequests = 1, precise = false }: { pricedRequests?: number; precise?: boolean } = {}
): string {
	if (costUsd === null || pricedRequests === 0) return '—';
	// A single request keeps sub-cent precision; totals round to cents.
	return precise ? formatCost(costUsd) : formatSpend(costUsd);
}

/** Explains a "—" billed value (tooltips and notes); never wrapped in parentheses. */
export const NO_COST_REPORTED = 'No cost reported · no known price for this model';

/**
 * `formatBilled` split into the value and an optional note, so callers render the note
 * themselves (muted, as a tooltip) instead of nesting pre-formatted strings.
 */
export function billedParts(
	costUsd: number | null,
	options: { pricedRequests?: number; precise?: boolean } = {}
): { value: string; note: string | null } {
	const value = formatBilled(costUsd, options);
	return { value, note: value === '—' ? NO_COST_REPORTED : null };
}

/**
 * API-equivalent value of subscription usage, formatted the same way everywhere:
 * "≈ $736.44", with "+" when some records had no known price (a lower bound), and
 * "Not priced" when nothing had a known price.
 */
export function formatApiValue(usd: number, lowerBound: boolean): string {
	if (usd === 0 && lowerBound) return 'Not priced';
	return `≈ ${formatSpend(usd)}${lowerBound ? '+' : ''}`;
}

// ── plan limits ──────────────────────────────────────────────────────────

export function resetLabel(resetsAt: number | null, now: number): string | null {
	if (!resetsAt) return null;
	const ms = resetsAt - now;
	// The stored percentage predates the reset; it's stale until the next sync.
	if (ms <= 0) return 'reset — awaiting sync';
	const minutes = Math.round(ms / 60_000);
	if (minutes < 60) return `resets in ${minutes}m`;
	const hours = Math.floor(minutes / 60);
	if (hours < 24) return `resets in ${hours}h ${minutes % 60}m`;
	return `resets ${new Intl.DateTimeFormat(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' }).format(resetsAt)}`;
}

/** The window's reset time has passed, so its stored percentage is from before the reset. */
export function isExpiredWindow(window: CodingUsageLimitWindow, now: number): boolean {
	return window.resetsAt !== null && window.resetsAt <= now;
}

/** Whole percent of a plan-limit window still available (100 − used, clamped to 0–100). */
export function remainingPercent(window: CodingUsageLimitWindow): number {
	return Math.min(100, Math.max(0, Math.round(100 - window.usedPercent)));
}

export type LimitLevel = 'ok' | 'warning' | 'critical' | 'stale';

/** Warning from 20% left, critical from 5%; `stale` once the reading predates a reset. */
export function limitLevel(window: CodingUsageLimitWindow, now: number): LimitLevel {
	if (isExpiredWindow(window, now)) return 'stale';
	const left = remainingPercent(window);
	return left <= 5 ? 'critical' : left <= 20 ? 'warning' : 'ok';
}

/** Limit windows grouped per provider account of each environment, in input order. */
export function groupUsageAccounts(
	windows: CodingUsageLimitWindow[],
	environmentNames: ReadonlyMap<string, string>,
	resetCredits: CodingResetCredits[] = []
): UsageAccount[] {
	const credits = new Map(resetCredits.map((c) => [`${c.environmentId}:${c.accountId}`, c]));
	const accounts = new Map<string, UsageAccount>();
	for (const w of windows) {
		const key = `${w.environmentId}:${w.accountId}`;
		let account = accounts.get(key);
		if (!account) {
			account = {
				key,
				environmentId: w.environmentId,
				environmentName: environmentNames.get(w.environmentId) ?? '',
				provider: w.provider,
				accountLabel: w.accountLabel,
				accountEmail: w.accountEmail,
				accountPlan: w.accountPlan,
				checkedAt: w.checkedAt,
				windows: [],
				resetCredits: credits.has(key)
					? {
							availableCount: credits.get(key)!.availableCount,
							nextExpiresAt: credits.get(key)!.nextExpiresAt
						}
					: null
			};
			accounts.set(key, account);
		}
		account.checkedAt = Math.max(account.checkedAt, w.checkedAt);
		account.windows.push(w);
	}
	return [...accounts.values()];
}

const WINDOW_KIND_RANK = { session: 0, other: 1, weekly: 2, monthly: 3 } as const;

/**
 * One account's main plan limit: the longest window, and of several equally long ones the
 * account-wide limit rather than one model's. A model's limit extends the id of the limit it
 * sits under (`seven_day_fable` under `seven_day`); labels and order are up to the provider.
 */
export function mainWindow(account: UsageAccount): CodingUsageLimitWindow {
	return account.windows.reduce((best, w) => {
		const longer = WINDOW_KIND_RANK[w.windowKind] - WINDOW_KIND_RANK[best.windowKind];
		if (longer !== 0) return longer > 0 ? w : best;
		return best.windowId.startsWith(`${w.windowId}_`) ? w : best;
	});
}

/**
 * One account's window that matters most: the live one closest to its cap, or,
 * when every window is past its reset (stale until the next sync), the most used.
 */
export function constrainingWindow(
	account: UsageAccount,
	now = Date.now()
): CodingUsageLimitWindow | null {
	const live = account.windows.filter((w) => !isExpiredWindow(w, now));
	const pool = live.length > 0 ? live : account.windows;
	return pool.reduce<CodingUsageLimitWindow | null>(
		(best, w) => (!best || w.usedPercent > best.usedPercent ? w : best),
		null
	);
}

/**
 * Accounts with the same login seen through several environments, once each
 * (the most recently checked copy). Accounts without an email are kept apart.
 */
export function distinctUsageAccounts(accounts: UsageAccount[]): UsageAccount[] {
	const loginKey = (a: UsageAccount) =>
		a.accountEmail ? `login:${a.provider}:${a.accountEmail.toLowerCase()}` : a.key;
	const latest = new Map<string, UsageAccount>();
	for (const account of accounts) {
		const seen = latest.get(loginKey(account));
		if (!seen || account.checkedAt > seen.checkedAt) latest.set(loginKey(account), account);
	}
	return accounts.filter((a) => latest.get(loginKey(a)) === a);
}

/** Accounts per provider (in first-seen order), each login once across environments. */
export function usageAccountsByProvider(
	accounts: UsageAccount[]
): { provider: string; accounts: UsageAccount[] }[] {
	const groups = new Map<string, UsageAccount[]>();
	for (const a of distinctUsageAccounts(accounts)) {
		groups.set(a.provider, [...(groups.get(a.provider) ?? []), a]);
	}
	return [...groups].map(([provider, list]) => ({ provider, accounts: list }));
}

/** The plan-limit window closest to its cap, across all accounts (expired windows skipped). */
export function mostUsedWindow(
	accounts: UsageAccount[],
	now = Date.now()
): { account: UsageAccount; window: CodingUsageLimitWindow } | null {
	let best: { account: UsageAccount; window: CodingUsageLimitWindow } | null = null;
	for (const account of accounts)
		for (const window of account.windows)
			if (!isExpiredWindow(window, now) && (!best || window.usedPercent > best.window.usedPercent))
				best = { account, window };
	return best;
}

// ── environments ─────────────────────────────────────────────────────────

/** Syncs one environment now; null when the request itself failed. */
export async function syncEnvironment(id: string): Promise<CodingEnvironment | null> {
	try {
		const res = await fetch(`/api/coding-environments/${id}/sync`, { method: 'POST' });
		if (!res.ok) return null;
		return ((await res.json()) as { environment: CodingEnvironment }).environment;
	} catch {
		return null;
	}
}

/** Below this a prepaid balance shows as low: a few long chats can use it up. */
export const LOW_BALANCE_USD = 1;

/** A prepaid provider's remaining budget (`/api/providers/balances`). */
export interface ProviderBudget {
	providerId: string;
	name: string;
	/** `account`: credits left on the account; `key`: left of the key's spending limit. */
	scope: 'account' | 'key';
	remaining: number;
}

type ServiceId = 'firecrawl' | 'brave' | 'perplexity';

/** What a service such as Firecrawl has left, counted in its own unit rather than money. */
export interface ServiceCredits {
	service: ServiceId;
	name: string;
	unit: 'credit' | 'search';
	remaining: number;
	/** Credits per billing period, without extra ones bought on top; null when unknown. */
	plan: number | null;
	periodEnd: string | null;
}

/** A service that stopped working because its credits or monthly limit are used up. */
export interface ServiceSpent {
	service: ServiceId;
	name: string;
	spent: 'credits' | 'monthly limit';
}

export type ServiceStatus = ServiceCredits | ServiceSpent;

/** "873 credits", "1 search". */
export function formatServiceAmount({
	remaining,
	unit
}: Pick<ServiceCredits, 'remaining' | 'unit'>): string {
	const plural = unit === 'search' ? 'searches' : 'credits';
	return `${remaining.toLocaleString()} ${remaining === 1 ? unit : plural}`;
}

/** Credits running out: none left, or under a tenth of the plan. */
export function serviceCreditLevel(
	credits: Pick<ServiceCredits, 'remaining' | 'plan'>
): 'ok' | 'warning' | 'critical' {
	if (credits.remaining <= 0) return 'critical';
	return credits.plan && credits.remaining < credits.plan / 10 ? 'warning' : 'ok';
}

/** The day a billing period ends, e.g. "Jan 1, 2027". */
export function formatPeriodEnd(periodEnd: string): string {
	return new Intl.DateTimeFormat(undefined, {
		day: 'numeric',
		month: 'short',
		year: 'numeric',
		// Periods turn over at midnight UTC; local time would show the day before in the Americas.
		timeZone: 'UTC'
	}).format(new Date(periodEnd));
}
