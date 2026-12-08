<script lang="ts">
	// Compact usage summary for the sidebar's Usage item (rendered inside its link): the
	// subscription closest to its cap as a ring around its provider icon, plus (for admins) the
	// prepaid OpenRouter budget closest to running out.
	import { onMount } from 'svelte';
	import { formatSpend, formatSpendCompact } from '$lib/formats.js';
	import { providerLabel } from '$lib/coding-environments.js';
	import { resolveBrand } from '$lib/provider-brand.js';
	import ProviderIcon from '../ProviderIcon.svelte';
	import AnimatedNumber from '../AnimatedNumber.svelte';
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

	/** Balances are account-wide provider settings, which only admins see. */
	let { admin = false }: { admin?: boolean } = $props();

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
					brand: resolveBrand(account.provider, account.accountLabel),
					label: sameProvider ? `${name} · ${who}` : name,
					initial: name.charAt(0).toUpperCase(),
					left,
					level: stale ? 'stale' : left <= 5 ? 'critical' : left <= 20 ? 'warning' : 'ok',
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

	// One meter: the account closest to its cap (stale ones only when all are stale).
	const tightest = $derived(
		[...rows].sort(
			(a, b) => Number(a.level === 'stale') - Number(b.level === 'stale') || a.left - b.left
		)[0]
	);
	// The tooltip lists every account.
	const title = $derived(rows.map((r) => r.title).join('\n\n'));

	// Ring geometry (viewBox units): the icon sits inside, the arc runs clockwise from 12 o'clock.
	const R = 11.25;
	const CIRC = 2 * Math.PI * R;
	const ringClass = $derived(
		tightest?.level === 'critical'
			? 'text-destructive'
			: tightest?.level === 'warning'
				? 'text-amber-600 dark:text-amber-400'
				: tightest?.level === 'stale'
					? 'text-muted-foreground/60'
					: 'text-foreground/60'
	);

	// A nearly used-up plan still shows a sliver of arc instead of vanishing.
	const arcPercent = $derived(
		tightest ? (tightest.left > 0 ? Math.min(100, Math.max(tightest.left, 6)) : 0) : 0
	);

	// The budget closest to running out; the tooltip lists every one.
	const budget = $derived([...budgets].sort((a, b) => a.remaining - b.remaining)[0]);
	const budgetLow = $derived(budget ? budget.remaining < LOW_BALANCE_USD : false);
	const budgetTitle = $derived(
		budgets
			.map(
				(b) =>
					`${b.name}: ${formatSpend(b.remaining)} left${b.scope === 'key' ? ' on this key' : ''}`
			)
			.join('\n')
	);
</script>

{#if budget}
	<!-- Before the ring, so the ring keeps its place whether or not there's a budget. Phones
	     have no room: the tile already shows the plan share. -->
	<span
		class="inline-flex shrink-0 items-center gap-1.5 text-xs whitespace-nowrap tabular-nums max-md:hidden {budgetLow
			? 'text-amber-600 dark:text-amber-400'
			: 'text-muted-foreground'}"
		title={budgetTitle}
	>
		<!-- Same badge as the plan ring, so both providers read alike. A balance has no fixed
		     total to fill against, so the circle stays whole and only turns amber when low. -->
		<span
			class="inline-grid size-[22px] shrink-0 place-items-center rounded-full border-[1.4px] {budgetLow
				? 'border-current'
				: 'border-foreground/20'}"
		>
			<ProviderIcon brand="openrouter" class="size-3.5 shrink-0" decorative />
		</span>
		<!-- Whole dollars past $100 (and $1.2k past $1,000) keep the row from overflowing; rounded
		     down, so a balance never reads as more than is there. -->
		<AnimatedNumber
			value={budget.remaining >= 100
				? formatSpendCompact(Math.floor(budget.remaining))
				: budget.remaining}
			format="usd"
		/><span class="sr-only"> left on {budget.name}</span>
	</span>
{/if}
{#if tightest}
	<!-- Phones show just a percentage after the tile's "Usage" label, so it's the share used
	     ("Usage 7%"), not left: anything wider spills past the drawer onto the page. -->
	<span
		class="inline-flex items-center gap-1.5 text-xs text-muted-foreground tabular-nums max-md:text-[11px]"
		{title}
	>
		<!-- The provider icon wrapped in its remaining-limit ring. -->
		<span
			class="relative inline-grid size-[22px] shrink-0 place-items-center max-md:hidden"
			aria-hidden="true"
		>
			<svg class="absolute inset-0 size-full -rotate-90" viewBox="0 0 24 24" aria-hidden="true">
				<circle cx="12" cy="12" r={R} fill="none" stroke-width="1.5" class="stroke-foreground/20" />
				<circle
					cx="12"
					cy="12"
					r={R}
					fill="none"
					stroke="currentColor"
					stroke-width="1.5"
					stroke-linecap="round"
					stroke-dasharray={CIRC}
					stroke-dashoffset={CIRC * (1 - arcPercent / 100)}
					class="{ringClass} transition-[stroke-dashoffset] duration-500"
				/>
			</svg>
			{#if tightest.brand}
				<ProviderIcon
					brand={tightest.brand}
					class="size-3.5 shrink-0 {tightest.level === 'stale' ? 'opacity-60' : ''}"
					decorative
				/>
			{:else}
				<span class="text-[8px] leading-none font-semibold" aria-hidden="true"
					>{tightest.initial}</span
				>
			{/if}
		</span>
		<span
			class={tightest.level === 'critical'
				? 'text-destructive'
				: tightest.level === 'warning'
					? 'text-amber-600 dark:text-amber-400'
					: tightest.level === 'stale'
						? 'line-through decoration-muted-foreground/60'
						: ''}
			><AnimatedNumber class="max-md:hidden" value={tightest.left / 100} format="percent" /><span
				class="sr-only max-md:hidden"
			>
				of {tightest.label} plan left</span
			><span class="md:hidden"
				>{100 - tightest.left}%<span class="sr-only"> of plan used</span></span
			></span
		>
	</span>
{/if}
