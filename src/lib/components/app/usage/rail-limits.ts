// What the desktop rail shows about usage limits: one tile per subscription (its tightest
// window) and one for the prepaid balance, as many as the rail has room for.
import { providerLabel, type CodingUsageLimitWindow } from '$lib/coding-environments.js';
import { formatSpend, formatSpendCompact } from '$lib/formats.js';
import { resolveBrand, type Brand } from '$lib/provider-brand.js';
import {
	constrainingWindow,
	limitLevel,
	remainingPercent,
	resetLabel,
	LOW_BALANCE_USD,
	type LimitLevel,
	type ProviderBudget,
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
	budget: ProviderBudget;
	value: string;
	label: string;
}

export type LimitTile = PlanTile | CreditTile;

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

/** One tile per prepaid balance, lowest first. */
export function creditTiles(budgets: ProviderBudget[]): CreditTile[] {
	return [...budgets]
		.sort((a, b) => a.remaining - b.remaining)
		.map((budget) => {
			const low = budget.remaining < LOW_BALANCE_USD;
			return {
				kind: 'credits',
				key: `credits:${budget.providerId}`,
				name: budget.name,
				brand: resolveBrand(budget.name) ?? 'openrouter',
				level: low ? 'warning' : 'ok',
				budget,
				// From $100 up, cents no longer fit the rail (or matter).
				value:
					budget.remaining >= 100
						? formatSpendCompact(budget.remaining)
						: formatSpend(budget.remaining),
				label: `${budget.name}: ${formatSpend(budget.remaining)} left${low ? ', running low' : ''}`
			};
		});
}

const SEVERITY: Record<LimitLevel, number> = { critical: 0, warning: 1, ok: 2, stale: 3 };

/** The worst level among tiles that are running low; null when none is. */
export function worstAlert(tiles: LimitTile[]): 'warning' | 'critical' | null {
	if (tiles.some((t) => t.level === 'critical')) return 'critical';
	return tiles.some((t) => t.level === 'warning') ? 'warning' : null;
}

/** Heights in px, which RailLimits sets on its elements, so the fit below matches the page. */
export const RAIL_HEIGHTS = { header: 24, plan: 62, credits: 56, more: 46, gap: 4 } as const;
const MAX_PLANS = 3;

function railHeight(visible: LimitTile[], hidden: number): number {
	const { header, gap, more } = RAIL_HEIGHTS;
	const tiles = visible.reduce((sum, t) => sum + gap + RAIL_HEIGHTS[t.kind], 0);
	return header + tiles + (hidden > 0 ? gap + more : 0);
}

/**
 * Picks the tiles that fit `height`: up to three plans and the lowest balance, then fewer
 * plans, then only the most urgent tile. `hidden` holds the rest, for the "+N" tile. With no
 * room for even one, nothing is visible.
 */
export function fitTiles(
	plans: PlanTile[],
	credits: CreditTile[],
	height: number
): { visible: LimitTile[]; hidden: LimitTile[] } {
	const all: LimitTile[] = [...plans, ...credits];
	if (all.length === 0) return { visible: [], hidden: [] };
	const options: LimitTile[][] = [];
	for (let n = Math.min(MAX_PLANS, plans.length); n >= Math.min(1, plans.length); n--) {
		options.push([...plans.slice(0, n), ...credits.slice(0, 1)]);
	}
	options.push([all.toSorted((a, b) => SEVERITY[a.level] - SEVERITY[b.level])[0]]);
	const visible =
		options.find((option) => railHeight(option, all.length - option.length) <= height) ?? [];
	return { visible, hidden: all.filter((t) => !visible.includes(t)) };
}
