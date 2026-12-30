import { describe, expect, it } from 'vitest';
import type { CodingUsageLimitWindow } from '$lib/coding-environments.js';
import { creditTiles, fitTiles, planTiles, shortDuration, worstAlert } from './rail-limits.js';
import type { UsageAccount } from './usage.js';

const MIN = 60_000;
const HOUR = 60 * MIN;
const NOW = Date.UTC(2026, 11, 22, 12);

function account(
	provider: string,
	windows: [used: number, resetsIn: number | null][],
	email = `${provider}@example.com`
): UsageAccount {
	const base = { environmentId: 'e', provider, accountLabel: provider, checkedAt: NOW };
	return {
		...base,
		key: `e:${provider}:${email}`,
		environmentName: 'Env',
		accountEmail: email,
		accountPlan: null,
		resetCredits: null,
		windows: windows.map(([usedPercent, resetsIn], i): CodingUsageLimitWindow => ({
			...base,
			accountId: email,
			accountEmail: email,
			accountPlan: null,
			windowId: `w${i}`,
			windowKind: 'weekly',
			windowLabel: 'Weekly',
			usedPercent,
			resetsAt: resetsIn === null ? null : NOW + resetsIn
		}))
	};
}
const budget = (remaining: number, providerId = 'or') => ({
	providerId,
	name: 'OpenRouter',
	scope: 'account' as const,
	remaining
});

const firecrawl = (remaining: number, plan: number | null = 1000) => ({
	service: 'firecrawl' as const,
	name: 'Firecrawl',
	unit: 'credit' as const,
	remaining,
	plan,
	periodEnd: null
});

describe('planTiles', () => {
	it("shows each account's tightest window, closest to its cap first and outdated last", () => {
		const tiles = planTiles(
			[
				account('claudeAgent', [
					[38, 2 * HOUR],
					[29, 50 * HOUR]
				]),
				account('grok', [[91, -12 * MIN]]),
				account('codex', [[82, 30 * HOUR]])
			],
			NOW
		);
		expect(tiles.map((t) => [t.brand, t.value, t.level])).toEqual([
			['openai', '18%', 'warning'],
			['claude', '62%', 'ok'],
			['grok', '9%', 'stale']
		]);
		expect(tiles[1].label).toBe('Claude: 62% left, resets in 2h 0m');
		expect(tiles[2].label).toContain('outdated, was 9% left');
	});

	it('swaps the percentage of a used-up plan for the time until it resets', () => {
		const [timed] = planTiles([account('codex', [[100, 38 * MIN]])], NOW);
		expect(timed).toMatchObject({ value: '38m', resetting: true, level: 'critical' });
		expect(timed.label).toBe('Codex: 0% left, resets in 38m, running low');
		const [untimed] = planTiles([account('codex', [[100, null]])], NOW);
		expect(untimed).toMatchObject({ value: '0%', resetting: false });
	});

	it('tells logins of one provider apart by initial, or number when initials clash', () => {
		const badges = (...emails: string[]) =>
			planTiles(
				emails.map((e, i) => account('codex', [[10 + i, HOUR]], e)),
				NOW
			)
				.map((t) => t.badge)
				.sort();
		expect(badges('me@example.com')).toEqual([null]);
		expect(badges('work@example.com', 'me@example.com')).toEqual(['M', 'W']);
		expect(badges('ada@example.com', 'anna@example.com')).toEqual(['1', '2']);
	});
});

describe('creditTiles', () => {
	it('warns below $1 and drops the cents from $100', () => {
		const tiles = creditTiles([budget(140.4, 'a'), budget(0.64, 'b'), budget(12.4, 'c')]);
		expect(tiles.map((t) => [t.value, t.level])).toEqual([
			['$0.64', 'warning'],
			['$12.40', 'ok'],
			['$140', 'ok']
		]);
	});

	it('counts a service in credits, after the balances unless it runs low', () => {
		const tiles = (remaining: number, plan?: number | null) =>
			creditTiles([budget(5)], [firecrawl(remaining, plan)]).map((t) => [t.name, t.value, t.level]);
		expect(tiles(1240)).toEqual([
			['OpenRouter', '$5.00', 'ok'],
			['Firecrawl', '1.2k', 'ok']
		]);
		expect(tiles(99)[0]).toEqual(['Firecrawl', '99', 'warning']);
		expect(tiles(0)[0]).toEqual(['Firecrawl', '0', 'critical']);
		expect(tiles(99, null)[1]).toEqual(['Firecrawl', '99', 'ok']);
		expect(creditTiles([], [firecrawl(99)])[0].label).toBe(
			'Firecrawl: 99 credits left, running low'
		);
	});
});

describe('service group', () => {
	const brave = (remaining: number) => ({
		...firecrawl(remaining, 2000),
		service: 'brave' as const,
		name: 'Brave',
		unit: 'search' as const
	});
	const spent = { service: 'perplexity', name: 'Perplexity', spent: 'credits' } as const;
	const summary = (services: Parameters<typeof creditTiles>[1]) =>
		creditTiles([budget(5)], services).map((t) => [t.name, t.value, t.level]);

	it('gives several services one tile, after the balances', () => {
		expect(summary([firecrawl(873), brave(1240)])).toEqual([
			['OpenRouter', '$5.00', 'ok'],
			['Web services', 'Web', 'ok']
		]);
		expect(summary([spent])[0]).toEqual(['Perplexity', '0', 'critical']);
	});

	it('comes first and counts the services that are out, else those running low', () => {
		expect(summary([firecrawl(50), brave(1), spent])[0]).toEqual([
			'Web services',
			'1 out',
			'critical'
		]);
		expect(summary([firecrawl(50), brave(1)])[0]).toEqual(['Web services', '2 low', 'warning']);
		expect(creditTiles([], [brave(900), spent])[0].label).toBe(
			'Web services. Perplexity: Out of credits. Brave: 900 searches left'
		);
	});
});

describe('fitTiles', () => {
	const plans = planTiles(
		['codex', 'claudeAgent', 'cursor', 'grok', 'opencode'].map((p, i) =>
			account(p, [[80 - i * 10, HOUR]])
		),
		NOW
	);
	const keys = (height: number, remaining = 12) => {
		const { visible, hidden } = fitTiles(plans, creditTiles([budget(remaining)]), height);
		return [visible.map((t) => t.name), hidden.length] as const;
	};

	it('drops plans, then all but the most urgent tile, as the room shrinks', () => {
		expect(keys(1000)).toEqual([['Codex', 'Claude', 'Cursor', 'OpenRouter'], 2]);
		expect(keys(260)).toEqual([['Codex', 'OpenRouter'], 4]);
		expect(keys(150)).toEqual([['Codex'], 5]);
		expect(keys(80)).toEqual([[], 6]);
	});

	it('shows several balances, and drops them down to one before any plan', () => {
		const credits = creditTiles([budget(5)], [firecrawl(873)]);
		const names = (height: number) =>
			fitTiles(plans.slice(0, 2), credits, height).visible.map((t) => t.name);
		expect(names(276)).toEqual(['Codex', 'Claude', 'OpenRouter', 'Firecrawl']);
		expect(names(275)).toEqual(['Codex', 'Claude', 'OpenRouter']);
	});

	it('flags a low balance that ends up hidden', () => {
		const { hidden } = fitTiles(plans, creditTiles([budget(0.5)]), 150);
		expect(worstAlert(hidden)).toBe('warning');
	});

	it('shows everything without a "+N" when it fits exactly', () => {
		const { visible, hidden } = fitTiles(plans.slice(0, 1), creditTiles([budget(5)]), 150);
		expect(visible).toHaveLength(2);
		expect(hidden).toEqual([]);
	});
});

describe('shortDuration', () => {
	it('rounds up to one unit', () => {
		expect([10_000, 38 * MIN, 61 * MIN, 23.5 * HOUR, 25 * HOUR].map(shortDuration)).toEqual([
			'1m',
			'38m',
			'2h',
			'1d',
			'2d'
		]);
	});
});
