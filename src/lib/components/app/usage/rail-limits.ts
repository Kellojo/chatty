// What the desktop rail shows about usage limits: one tile per subscription (its tightest
// window) and one per prepaid balance or service with credits, as many as the rail has room for.
import { providerLabel, type CodingUsageLimitWindow } from '$lib/coding-environments.js';
import { formatCount, formatSpend, formatSpendCompact } from '$lib/formats.js';
import { resolveBrand, type Brand } from '$lib/provider-brand.js';
import {
	constrainingWindow,
	limitLevel,
	remainingPercent,
	resetLabel,
	formatServiceAmount,
	serviceCreditLevel,
	LOW_BALANCE_USD,
	type LimitLevel,
	type ProviderBudget,
	type ServiceStatus,
	type UsageAccount
} from './usage.js';

export interface PlanTile {
	kind: 'plan';
	key: string;
	name: string;
	brand: Brand | null;
	level: LimitLevel;
	account: UsageAccount;
	/** The window the ring shows: the one closest to its cap. */
	window: CodingUsageLimitWindow;
	left: number;
	/** Under the ring: the percentage left, or the time until reset once it's used up. */
	value: string;
	/** `value` is a time until reset. */
	resetting: boolean;
	/** Tells several logins of one provider apart; null when there is only one. */
	badge: string | null;
	label: string;
}

export interface CreditTile {
	kind: 'credits';
	key: string;
	name: string;
	brand: Brand | null;
	level: LimitLevel;
	/** What is left: of a prepaid balance in dollars, or of a service in its own credits. */
	source: ProviderBudget | ServiceStatus;
	/** Under the logo, short enough for the rail. */
	value: string;
	/** The exact amount with its unit, "$4.99 left" or "873 credits left", or "Out of credits". */
	amount: string;
	label: string;
}

/** Several services (Firecrawl, search providers) sharing one tile. */
export interface ServicesTile {
	kind: 'services';
	key: 'services';
	name: string;
	level: LimitLevel;
	/** Those running low first. */
	tiles: CreditTile[];
	/** How many are used up or low; what the services are for when none is. */
	value: string;
	label: string;
}

export type LimitTile = PlanTile | CreditTile | ServicesTile;

/** "38m", "3h", "2d": rounded up, so it never promises a reset too early. */
export function shortDuration(ms: number): string {
	const minutes = Math.max(1, Math.ceil(ms / 60_000));
	if (minutes < 60) return `${minutes}m`;
	const hours = Math.ceil(minutes / 60);
	return hours < 24 ? `${hours}h` : `${Math.ceil(hours / 24)}d`;
}

const who = (account: UsageAccount) => account.accountEmail ?? account.accountLabel;
const initial = (account: UsageAccount) => who(account).trim().charAt(0).toUpperCase();

/** The account's initial, or its position when the provider's logins share an initial. */
function accountBadge(account: UsageAccount, accounts: UsageAccount[]): string | null {
	const siblings = accounts.filter((a) => a.provider === account.provider);
	if (siblings.length < 2) return null;
	const initials = new Set(siblings.map(initial));
	return initials.size === siblings.length && !initials.has('')
		? initial(account)
		: String(siblings.indexOf(account) + 1);
}

/** One tile per account, closest to its cap first; outdated readings last. */
export function planTiles(accounts: UsageAccount[], now: number): PlanTile[] {
	return accounts
		.flatMap((account): PlanTile[] => {
			const window = constrainingWindow(account, now);
			if (!window) return [];
			const name = providerLabel(account.provider);
			const left = remainingPercent(window);
			const level = limitLevel(window, now);
			const badge = accountBadge(account, accounts);
			const reset = resetLabel(window.resetsAt, now);
			const resetting = left === 0 && level !== 'stale' && window.resetsAt !== null;
			const state =
				level === 'stale'
					? `outdated, was ${left}% left before the reset`
					: [`${left}% left`, reset, level === 'ok' ? null : 'running low']
							.filter(Boolean)
							.join(', ');
			return [
				{
					kind: 'plan',
					key: account.key,
					name,
					brand: resolveBrand(account.provider),
					level,
					account,
					window,
					left,
					value: resetting ? shortDuration(window.resetsAt! - now) : `${left}%`,
					resetting,
					badge,
					label: `${name}${badge ? ` (${who(account)})` : ''}: ${state}`
				}
			];
		})
		.sort((a, b) => Number(a.level === 'stale') - Number(b.level === 'stale') || a.left - b.left);
}

const SEVERITY: Record<LimitLevel, number> = { critical: 0, warning: 1, ok: 2, stale: 3 };

function budgetTile(budget: ProviderBudget): CreditTile {
	const low = budget.remaining < LOW_BALANCE_USD;
	const spend = formatSpend(budget.remaining);
	const amount = `${spend} left`;
	return {
		kind: 'credits',
		key: `credits:${budget.providerId}`,
		name: budget.name,
		brand: resolveBrand(budget.name) ?? 'openrouter',
		level: low ? 'warning' : 'ok',
		source: budget,
		// From $100 up, cents no longer fit the rail (or matter).
		value: budget.remaining >= 100 ? formatSpendCompact(budget.remaining) : spend,
		amount,
		label: `${budget.name}: ${amount}${low ? ', running low' : ''}`
	};
}

function serviceTile(status: ServiceStatus): CreditTile {
	const base = {
		kind: 'credits' as const,
		key: `service:${status.service}`,
		name: status.name,
		brand: resolveBrand(status.service),
		source: status
	};
	if ('spent' in status) {
		const amount = status.spent === 'credits' ? 'Out of credits' : 'Monthly limit reached';
		return { ...base, level: 'critical', value: '0', amount, label: `${status.name}: ${amount}` };
	}
	const level = serviceCreditLevel(status);
	const amount = `${formatServiceAmount(status)} left`;
	return {
		...base,
		level,
		value: formatCount(status.remaining),
		amount,
		label: `${status.name}: ${amount}${level === 'ok' ? '' : ', running low'}`
	};
}

const bySeverity = (a: LimitTile, b: LimitTile) => SEVERITY[a.level] - SEVERITY[b.level];

/** A single service keeps its own tile, which has room for the amount. */
function serviceTiles(services: ServiceStatus[]): (CreditTile | ServicesTile)[] {
	const tiles = services.map(serviceTile).sort(bySeverity);
	if (tiles.length < 2) return tiles;
	const level = worstAlert(tiles) ?? 'ok';
	const count = tiles.filter((t) => t.level === level).length;
	return [
		{
			kind: 'services',
			key: 'services',
			name: 'Web services',
			level,
			tiles,
			value: level === 'ok' ? 'Web' : `${count} ${level === 'critical' ? 'out' : 'low'}`,
			label: `Web services. ${tiles.map((t) => t.label).join('. ')}`
		}
	];
}

/**
 * One tile per prepaid balance, lowest first, then one for the services. Those running low come
 * before the rest, since dollars and credits can't be compared.
 */
export function creditTiles(
	budgets: ProviderBudget[],
	services: ServiceStatus[] = []
): (CreditTile | ServicesTile)[] {
	return [
		...budgets.toSorted((a, b) => a.remaining - b.remaining).map(budgetTile),
		...serviceTiles(services)
	].sort(bySeverity);
}

/** The worst level among tiles that are running low; null when none is. */
export function worstAlert(tiles: LimitTile[]): 'warning' | 'critical' | null {
	if (tiles.some((t) => t.level === 'critical')) return 'critical';
	return tiles.some((t) => t.level === 'warning') ? 'warning' : null;
}

/** Heights in px, which RailLimits sets on its elements, so the fit below matches the page. */
export const RAIL_HEIGHTS = {
	header: 24,
	plan: 62,
	credits: 56,
	services: 56,
	more: 46,
	gap: 4
} as const;
const MAX_PLANS = 3;
const MAX_CREDITS = 3;

function railHeight(visible: LimitTile[], hidden: number): number {
	const { header, gap, more } = RAIL_HEIGHTS;
	const tiles = visible.reduce((sum, t) => sum + gap + RAIL_HEIGHTS[t.kind], 0);
	return header + tiles + (hidden > 0 ? gap + more : 0);
}

/**
 * Picks the tiles that fit `height`: up to three plans and three balances, then fewer
 * balances (down to one), then fewer plans, then only the most urgent tile. `hidden` holds the rest, for the "+N" tile. With no
 * room for even one, nothing is visible.
 */
export function fitTiles(
	plans: PlanTile[],
	credits: (CreditTile | ServicesTile)[],
	height: number
): { visible: LimitTile[]; hidden: LimitTile[] } {
	const all: LimitTile[] = [...plans, ...credits];
	if (all.length === 0) return { visible: [], hidden: [] };
	const options: LimitTile[][] = [];
	const maxPlans = Math.min(MAX_PLANS, plans.length);
	for (let n = Math.min(MAX_CREDITS, credits.length); n > 1; n--) {
		options.push([...plans.slice(0, maxPlans), ...credits.slice(0, n)]);
	}
	for (let n = maxPlans; n >= Math.min(1, plans.length); n--) {
		options.push([...plans.slice(0, n), ...credits.slice(0, 1)]);
	}
	options.push([all.toSorted(bySeverity)[0]]);
	const visible =
		options.find((option) => railHeight(option, all.length - option.length) <= height) ?? [];
	return { visible, hidden: all.filter((t) => !visible.includes(t)) };
}
