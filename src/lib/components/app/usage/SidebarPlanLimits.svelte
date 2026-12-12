<script lang="ts">
	// Compact usage summary for the sidebar's Usage item (rendered inside its link). Healthy, it's
	// one quiet value like its sibling rows ("85% left"); once the tightest subscription or (for
	// admins) a prepaid budget runs low, it turns into a chip naming that limit. Everything else
	// lives in the tooltip and on /usage.
	import { onMount } from 'svelte';
	import { formatCount, formatSpend } from '$lib/formats.js';
	import { providerLabel } from '$lib/coding-environments.js';
	import AnimatedNumber from '../AnimatedNumber.svelte';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import { onServerEvent, onServerEventResync } from '$lib/state/events.svelte.js';
	import {
		constrainingWindow,
		distinctUsageAccounts,
		isExpiredWindow,
		remainingPercent,
		resetLabel,
		LOW_BALANCE_USD,
		type ProviderBudget,
		type UsageAccount
	} from './usage.js';

	let {
		admin = false,
		requests = null,
		alert = $bindable(null)
	}: {
		/** Balances are account-wide provider settings, which only admins see. */
		admin?: boolean;
		/** Proxy request totals, only listed in the tooltip. */
		requests?: { total: number; running: number } | null;
		/** The worst low limit, so the row around this can tint itself. */
		alert?: 'warning' | 'critical' | null;
	} = $props();

	type Level = 'ok' | 'warning' | 'critical' | 'stale';

	// Limits only change when an environment syncs (every 15 min server-side).
	const REFRESH_MS = 5 * 60_000;

	let accounts = $state<UsageAccount[]>([]);
	let budgets = $state<ProviderBudget[]>([]);
	let now = $state(Date.now());

	async function refreshBudgets() {
		if (!admin) return;
		try {
			const res = await fetch('/api/providers/balances');
			if (res.ok) budgets = ((await res.json()) as { budgets: ProviderBudget[] }).budgets;
		} catch {
			// Keep the last known balances.
		}
	}

	// Requests finish in bursts (agent steps); refetch once the burst settles. The server
	// caches each balance for a minute, so this never asks OpenRouter more often than that.
	let budgetTimer: ReturnType<typeof setTimeout> | undefined;
	function scheduleBudgetRefresh() {
		clearTimeout(budgetTimer);
		budgetTimer = setTimeout(() => void refreshBudgets(), 5_000);
	}

	async function refresh() {
		try {
			const res = await fetch('/api/coding-environments/limits');
			if (!res.ok) return;
			const data = (await res.json()) as { accounts: UsageAccount[] };
			accounts = distinctUsageAccounts(data.accounts);
		} catch {
			// Keep the last known limits.
		}
	}

	onMount(() => {
		void refresh();
		void refreshBudgets();
		const tick = setInterval(() => (now = Date.now()), 60_000);
		const poll = setInterval(() => {
			if (document.hidden) return;
			void refresh();
			void refreshBudgets();
		}, REFRESH_MS);
		const offResync = onServerEventResync(() => {
			void refresh();
			void refreshBudgets();
		});
		const offEvent = onServerEvent((event) => {
			if (event.type === 'proxy.request.finished') scheduleBudgetRefresh();
		});
		return () => {
			clearInterval(tick);
			clearInterval(poll);
			clearTimeout(budgetTimer);
			offResync();
			offEvent();
		};
	});

	const rows = $derived(
		accounts.flatMap((account) => {
			const window = constrainingWindow(account, now);
			if (!window) return [];
			const sameProvider = accounts.filter((a) => a.provider === account.provider).length > 1;
			const name = providerLabel(account.provider);
			const left = remainingPercent(window);
			const stale = isExpiredWindow(window, now);
			const reset = resetLabel(window.resetsAt, now);
			const who = account.accountEmail ?? account.accountLabel;
			return [
				{
					key: account.key,
					name,
					label: sameProvider ? `${name} · ${who}` : name,
					left,
					level: (stale
						? 'stale'
						: left <= 5
							? 'critical'
							: left <= 20
								? 'warning'
								: 'ok') as Level,
					title: [
						`${name}${account.accountPlan ? ` ${account.accountPlan}` : ''} (${who})`,
						stale
							? `${window.windowLabel}: outdated, last reading ${left}% left`
							: `${window.windowLabel}: ${left}% left${reset ? ` · ${reset}` : ''}`,
						account.environmentName ? `via ${account.environmentName}` : ''
					]
						.filter(Boolean)
						.join('\n')
				}
			];
		})
	);

	// One value: the account closest to its cap (stale ones only when all are stale).
	const tightest = $derived(
		[...rows].sort(
			(a, b) => Number(a.level === 'stale') - Number(b.level === 'stale') || a.left - b.left
		)[0]
	);

	// The budget closest to running out.
	const budget = $derived([...budgets].sort((a, b) => a.remaining - b.remaining)[0]);
	const budgetLow = $derived(budget ? budget.remaining < LOW_BALANCE_USD : false);

	// Every limit that's running low, worst first: the chip names the first and counts the rest.
	const lows = $derived(
		[
			tightest && (tightest.level === 'critical' || tightest.level === 'warning')
				? { level: tightest.level, text: `${tightest.name} ${tightest.left}%` }
				: null,
			budget && budgetLow
				? { level: 'warning' as const, text: `${budget.name} ${formatSpend(budget.remaining)}` }
				: null
		]
			.filter((low) => low !== null)
			.sort((a, b) => Number(b.level === 'critical') - Number(a.level === 'critical'))
	);

	$effect(() => {
		alert = lows[0]?.level ?? null;
	});

	// The tooltip lists every account, budget and the request totals.
	const title = $derived(
		[
			...rows.map((r) => r.title),
			budgets
				.map(
					(b) =>
						`${b.name}: ${formatSpend(b.remaining)} left${b.scope === 'key' ? ' on this key' : ''}`
				)
				.join('\n'),
			requests
				? `${formatCount(requests.total)} requests all time · ${requests.running} running`
				: ''
		]
			.filter(Boolean)
			.join('\n\n')
	);
	const toneClass = (level: Level) =>
		level === 'critical'
			? 'text-destructive'
			: level === 'warning'
				? 'text-amber-600 dark:text-amber-400'
				: '';
</script>

{#if lows[0]}
	{@const low = lows[0]}
	<!-- Phones only have room for the plain value below. -->
	<span
		class="inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[11px] leading-none font-semibold whitespace-nowrap tabular-nums max-md:hidden {low.level ===
		'critical'
			? 'bg-destructive/15 text-destructive'
			: 'bg-amber-500/15 text-amber-600 dark:text-amber-400'}"
		{title}
	>
		<TriangleAlertIcon class="size-3 shrink-0" aria-hidden="true" />
		{low.text}<span class="sr-only"> left</span>{#if lows.length > 1}<span
				class="font-medium opacity-75"
				>+{lows.length - 1}<span class="sr-only"> more limit low</span></span
			>{/if}
	</span>
{/if}
{#if tightest}
	<!-- Phones show just a percentage after the tile's "Usage" label, so it's the share used
	     ("Usage 7%"), not left: anything wider spills past the drawer onto the page. -->
	<span
		class="text-xs whitespace-nowrap text-muted-foreground tabular-nums max-md:text-[11px] {lows.length
			? 'md:hidden'
			: ''}"
		{title}
	>
		<span
			class="max-md:hidden {tightest.level === 'stale'
				? 'line-through decoration-muted-foreground/60'
				: ''}"
			><AnimatedNumber value={tightest.left / 100} format="percent" /> left<span class="sr-only">
				of {tightest.label} plan</span
			></span
		><span class="md:hidden {toneClass(tightest.level)}"
			>{100 - tightest.left}%<span class="sr-only"> of plan used</span></span
		>
	</span>
{:else if budget && !lows.length}
	<!-- No subscription to show: the budget stands in. Phones have no room for it. -->
	<span class="text-xs whitespace-nowrap text-muted-foreground tabular-nums max-md:hidden" {title}>
		<AnimatedNumber
			value={budget.remaining >= 100 ? Math.floor(budget.remaining) : budget.remaining}
			format="usd"
		/><span class="sr-only"> left on {budget.name}</span>
	</span>
{/if}
