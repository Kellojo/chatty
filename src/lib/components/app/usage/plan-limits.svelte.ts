import { onServerEvent, onServerEventResync } from '$lib/state/events.svelte.js';
import {
	distinctUsageAccounts,
	type ProviderBudget,
	type ServiceStatus,
	type UsageAccount
} from './usage.js';

// Limits only change when an environment syncs (every 15 min server-side).
const REFRESH_MS = 5 * 60_000;

/** The sidebar's live view of subscription limits and, for admins, prepaid balances and service credits. */
export class PlanLimits {
	accounts = $state.raw<UsageAccount[]>([]);
	budgets = $state.raw<ProviderBudget[]>([]);
	services = $state.raw<ServiceStatus[]>([]);
	now = $state(Date.now());

	#admin: () => boolean;

	/** Balances are account-wide provider settings, which only admins may read. */
	constructor(admin: () => boolean) {
		this.#admin = admin;
	}

	/** Loads the limits and keeps them current; returns the cleanup (call it from `onMount`). */
	start(): () => void {
		const refresh = () => {
			void this.#refreshAccounts();
			void this.#refreshBudgets();
		};
		refresh();
		const tick = setInterval(() => (this.now = Date.now()), 60_000);
		const poll = setInterval(() => {
			if (!document.hidden) refresh();
		}, REFRESH_MS);
		const offResync = onServerEventResync(refresh);
		// Requests finish in bursts (agent steps); refetch once the burst settles. The server
		// caches each balance for a minute, so this never asks a provider more often than that.
		let budgetTimer: ReturnType<typeof setTimeout> | undefined;
		const offEvent = onServerEvent((event) => {
			if (event.type !== 'proxy.request.finished') return;
			clearTimeout(budgetTimer);
			budgetTimer = setTimeout(() => void this.#refreshBudgets(), 5_000);
		});
		return () => {
			clearInterval(tick);
			clearInterval(poll);
			clearTimeout(budgetTimer);
			offResync();
			offEvent();
		};
	}

	async #refreshAccounts() {
		try {
			const res = await fetch('/api/coding-environments/limits');
			if (!res.ok) return;
			const data = (await res.json()) as { accounts: UsageAccount[] };
			this.accounts = distinctUsageAccounts(data.accounts);
			this.now = Date.now();
		} catch {
			// Keep the last known limits.
		}
	}

	async #refreshBudgets() {
		if (!this.#admin()) return;
		try {
			const res = await fetch('/api/providers/balances');
			if (!res.ok) return;
			const data = (await res.json()) as { budgets: ProviderBudget[]; services: ServiceStatus[] };
			this.budgets = data.budgets;
			this.services = data.services;
		} catch {
			// Keep the last known balances.
		}
	}
}
