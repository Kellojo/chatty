<script lang="ts">
	// What's left of every subscription, prepaid balance and service, at the bottom of the desktop
	// rail. Fills the rail's free space and shows as many tiles as fit, the rest behind "+N".
	import { resolve } from '$app/paths';
	import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
	import ClockIcon from '@lucide/svelte/icons/clock';
	import GaugeIcon from '@lucide/svelte/icons/gauge';
	import RotateCwIcon from '@lucide/svelte/icons/rotate-cw';
	import type { CodingUsageLimitWindow } from '$lib/coding-environments.js';
	import { formatTimeAgo } from '$lib/datetime.js';
	import { formatSpend } from '$lib/formats.js';
	import type { Brand } from '$lib/provider-brand.js';
	import ProviderIcon from '../ProviderIcon.svelte';
	import type { PlanLimits } from './plan-limits.svelte.js';
	import {
		creditTiles,
		fitTiles,
		planTiles,
		RAIL_HEIGHTS,
		worstAlert,
		type CreditTile,
		type PlanTile
	} from './rail-limits.js';
	import RailTile from './RailTile.svelte';
	import {
		formatPeriodEnd,
		limitLevel,
		remainingPercent,
		resetLabel,
		type LimitLevel
	} from './usage.js';

	let {
		limits,
		uncovered = $bindable(null),
		onnavigate
	}: {
		limits: PlanLimits;
		/** A low limit the rail has no room to show at all, for the Usage item to flag. */
		uncovered?: 'warning' | 'critical' | null;
		onnavigate?: () => void;
	} = $props();

	let height = $state(0);

	const plans = $derived(planTiles(limits.accounts, limits.now));
	const credits = $derived(creditTiles(limits.budgets, limits.services));
	const fit = $derived(fitTiles(plans, credits, height));
	/** Behind "+N", where grouped services are listed one by one. */
	const hidden = $derived(fit.hidden.flatMap((t) => (t.kind === 'services' ? t.tiles : [t])));
	const hiddenAlert = $derived(worstAlert(hidden));

	$effect(() => {
		uncovered = fit.visible.length === 0 ? hiddenAlert : null;
	});

	const usageHref = resolve('usage');
	const plansHref = resolve('usage/subscriptions');
	const servicesHref = resolve('settings/services');

	const RADIUS = 14;
	const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

	const textTone: Record<LimitLevel, string> = {
		ok: '',
		stale: '',
		warning: 'font-semibold text-warning-foreground',
		critical: 'font-semibold text-destructive'
	};
	const barTone: Record<LimitLevel, string> = {
		ok: 'bg-foreground/70',
		stale: 'bg-foreground/30',
		warning: 'bg-warning',
		critical: 'bg-destructive'
	};
	const arcTone: Record<LimitLevel, string> = {
		ok: 'stroke-muted-foreground group-hover/tile:stroke-foreground',
		stale: 'stroke-foreground/40',
		warning: 'stroke-warning',
		critical: 'stroke-destructive'
	};
</script>

{#snippet logo(brand: Brand | null, size: string)}
	{#if brand}
		<ProviderIcon {brand} class={size} decorative />
	{:else}
		<GaugeIcon class={size} aria-hidden="true" />
	{/if}
{/snippet}

{#snippet ring(tile: PlanTile)}
	<span class="relative size-8 shrink-0">
		<svg viewBox="0 0 32 32" class="size-8 -rotate-90" fill="none" stroke-width="2.5">
			<!-- Used up, the whole track turns red: an empty gray ring reads as "no data". -->
			<circle
				cx="16"
				cy="16"
				r={RADIUS}
				class={tile.level !== 'critical'
					? 'stroke-foreground/15'
					: tile.left === 0
						? 'stroke-destructive'
						: 'stroke-destructive/40'}
			/>
			{#if tile.left > 0}
				<circle
					cx="16"
					cy="16"
					r={RADIUS}
					stroke-linecap="round"
					stroke-dasharray="{(CIRCUMFERENCE * tile.left) / 100} {CIRCUMFERENCE}"
					class="transition-[stroke-dasharray] duration-500 motion-reduce:transition-none {arcTone[
						tile.level
					]}"
				/>
			{/if}
		</svg>
		<span
			class="absolute inset-0 flex items-center justify-center {tile.level === 'stale'
				? 'opacity-60'
				: 'opacity-85 group-hover/tile:opacity-100'}"
		>
			{@render logo(tile.brand, 'size-3.5')}
		</span>
		{#if tile.badge}
			<span
				class="absolute -right-[7px] -bottom-1 h-3.5 min-w-3.5 rounded-full bg-[color-mix(in_oklab,var(--foreground)_25%,var(--background))] text-center text-[10px] leading-3.5 font-bold text-foreground ring-2 ring-background"
			>
				{tile.badge}
			</span>
		{/if}
		{#if tile.level === 'stale'}
			<span class="absolute -top-1 -right-1.5 rounded-full bg-background p-0.5 text-foreground">
				<ClockIcon class="size-3" strokeWidth={2.5} />
			</span>
		{/if}
	</span>
{/snippet}

{#snippet bar(level: LimitLevel, left: number)}
	<div class="h-1 overflow-hidden rounded-full bg-foreground/15">
		<div class="h-full rounded-full {barTone[level]}" style:width="{left}%"></div>
	</div>
{/snippet}

{#snippet limitWindow(name: string, w: CodingUsageLimitWindow)}
	{@const level = limitLevel(w, limits.now)}
	{@const left = remainingPercent(w)}
	{@const reset = resetLabel(w.resetsAt, limits.now)}
	<div class="flex min-w-0 flex-1 flex-col gap-1.5">
		<div class="flex justify-between gap-2">
			<span class="truncate">{name}</span>
			<span class="shrink-0 font-medium tabular-nums {textTone[level]}">
				{level === 'stale' ? 'Waiting for sync' : `${left}% left`}
			</span>
		</div>
		{@render bar(level, left)}
		{#if level === 'stale'}
			<p class="text-xs text-foreground/75">Has reset since, was {left}% left</p>
		{:else if reset}
			<p class="text-xs text-foreground/75 first-letter:uppercase">{reset}</p>
		{/if}
	</div>
{/snippet}

{#snippet cardFooter(href: string, note: string, link = 'Open usage')}
	<div class="flex justify-between gap-2 border-t pt-2.5 text-xs text-muted-foreground">
		<span class="truncate">{note}</span>
		<!-- Same link as the tile, which is the one the keyboard reaches. `href` is resolved. -->
		<!-- eslint-disable svelte/no-navigation-without-resolve -->
		<a
			{href}
			tabindex="-1"
			onclick={onnavigate}
			class="ml-auto flex shrink-0 items-center gap-0.5 font-medium text-foreground hover:underline"
		>
			{link}
			<ChevronRightIcon class="size-3" aria-hidden="true" />
		</a>
		<!-- eslint-enable svelte/no-navigation-without-resolve -->
	</div>
{/snippet}

{#snippet logoStack(tiles: (PlanTile | CreditTile)[])}
	<span class="flex -space-x-1.5">
		{#each tiles as tile (tile.key)}
			<span
				class="flex size-5 items-center justify-center rounded-full bg-muted ring-2 ring-background"
			>
				{@render logo(tile.brand, 'size-3')}
			</span>
		{/each}
	</span>
{/snippet}

{#snippet cardTitle(tile: PlanTile | CreditTile, aside: string | null)}
	<div class="flex items-center gap-2">
		{@render logo(tile.brand, 'size-4 shrink-0')}
		<span class="truncate text-sm font-semibold">{tile.name}</span>
		{#if aside}<span class="ml-auto shrink-0 text-xs text-muted-foreground">{aside}</span>{/if}
	</div>
{/snippet}

<div class="flex min-h-0 w-full flex-1 flex-col justify-end" bind:clientHeight={height}>
	{#if fit.visible.length > 0}
		<div
			class="flex animate-in flex-col items-center duration-300 fade-in-0 motion-reduce:animate-none"
			style="gap:{RAIL_HEIGHTS.gap}px"
			role="group"
			aria-label="Plan limits and credits left"
			data-rail-limits
		>
			<div
				class="flex shrink-0 flex-col items-center justify-between pb-0.5"
				style="height:{RAIL_HEIGHTS.header}px"
				aria-hidden="true"
			>
				<div class="h-px w-10 bg-border"></div>
				<span class="text-[10px] leading-none font-medium text-muted-foreground">Left</span>
			</div>
			{#each fit.visible as tile (tile.key)}
				{#if tile.kind === 'plan'}
					<RailTile
						href={plansHref}
						label={tile.label}
						height={RAIL_HEIGHTS.plan}
						onclick={onnavigate}
					>
						{@render ring(tile)}
						<span class="flex items-center gap-0.5 {textTone[tile.level]}">
							{#if tile.resetting}<RotateCwIcon class="size-2.5" strokeWidth={2.5} />{/if}
							{tile.value}
						</span>
						{#snippet card()}
							<div>
								{@render cardTitle(tile, tile.account.accountPlan)}
								<p class="mt-0.5 truncate text-xs text-muted-foreground">
									{tile.account.accountEmail ?? tile.account.accountLabel}
								</p>
							</div>
							{#each tile.account.windows as w (w.windowId)}
								{@render limitWindow(w.windowLabel, w)}
							{/each}
							{@render cardFooter(
								plansHref,
								`Synced ${formatTimeAgo(tile.account.checkedAt, limits.now)}`
							)}
						{/snippet}
					</RailTile>
				{:else if tile.kind === 'services'}
					<RailTile
						href={servicesHref}
						label={tile.label}
						height={RAIL_HEIGHTS.services}
						onclick={onnavigate}
					>
						<span class="flex h-6.5 items-center">{@render logoStack(tile.tiles.slice(0, 3))}</span>
						<span class={textTone[tile.level]}>{tile.value}</span>
						{#snippet card()}
							<p class="text-sm font-semibold">{tile.name}</p>
							{#each tile.tiles as item (item.key)}
								<div class="flex gap-2.5">
									<span class="mt-0.5 shrink-0">{@render logo(item.brand, 'size-3.5')}</span>
									<div class="min-w-0 flex-1">
										<div class="flex justify-between gap-2">
											<span class="truncate">{item.name}</span>
											<span class="shrink-0 font-medium tabular-nums {textTone[item.level]}">
												{item.amount}
											</span>
										</div>
										{#if 'spent' in item.source}
											<p class="text-xs text-muted-foreground">Clears after a search works again</p>
										{:else if 'periodEnd' in item.source && item.source.periodEnd}
											<p class="text-xs text-muted-foreground">
												Renews {formatPeriodEnd(item.source.periodEnd)}
											</p>
										{/if}
									</div>
								</div>
							{/each}
							{@render cardFooter(servicesHref, '', 'Open services')}
						{/snippet}
					</RailTile>
				{:else}
					{@const service = 'service' in tile.source ? tile.source : null}
					{@const href = service ? servicesHref : usageHref}
					<!-- No ring: a balance has no maximum to measure against, and extra credits can
					     exceed a service's plan. -->
					<RailTile {href} label={tile.label} height={RAIL_HEIGHTS.credits} onclick={onnavigate}>
						<span class="flex h-6.5 items-center">{@render logo(tile.brand, 'size-4.5')}</span>
						<span class={textTone[tile.level]}>{tile.value}</span>
						{#snippet card()}
							{@const credits = service && 'remaining' in service ? service : null}
							{@render cardTitle(
								tile,
								!service ? 'Prepaid' : credits?.unit === 'search' ? 'Searches' : 'Credits'
							)}
							{#if service && 'spent' in service}
								<div>
									<p class="font-semibold text-destructive">{tile.amount}</p>
									<p class="mt-0.5 text-xs text-muted-foreground">
										The last search failed. This clears after the next one that works.
									</p>
								</div>
							{:else}
								<p class="flex items-baseline gap-2">
									<span class="text-[22px] leading-tight font-semibold tabular-nums">
										{'scope' in tile.source
											? formatSpend(tile.source.remaining)
											: credits?.remaining.toLocaleString()}
									</span>
									<span class="text-muted-foreground">
										{#if 'scope' in tile.source}
											left on {tile.source.scope === 'key' ? 'this key' : 'the account'}
										{:else}
											left{credits?.plan ? ` · plan has ${credits.plan.toLocaleString()}` : ''}
										{/if}
									</span>
								</p>
							{/if}
							{@render cardFooter(
								href,
								credits?.periodEnd ? `Renews ${formatPeriodEnd(credits.periodEnd)}` : '',
								service ? 'Open services' : undefined
							)}
						{/snippet}
					</RailTile>
				{/if}
			{/each}
			{#if hidden.length > 0}
				<RailTile
					href={usageHref}
					label="{hidden.length} more. {hidden.map((t) => t.label).join('. ')}"
					height={RAIL_HEIGHTS.more}
					onclick={onnavigate}
				>
					{@render logoStack(hidden.slice(0, 2))}
					<span class={hiddenAlert ? textTone[hiddenAlert] : 'text-muted-foreground'}>
						+{hidden.length}{hiddenAlert ? ' low' : ''}
					</span>
					{#snippet card()}
						<p class="text-sm font-semibold">{hidden.length} more</p>
						{#each hidden as tile (tile.key)}
							<div class="flex gap-2.5">
								<span class="mt-0.5 shrink-0">{@render logo(tile.brand, 'size-3.5')}</span>
								{#if tile.kind === 'plan'}
									{@render limitWindow(
										tile.badge
											? `${tile.name} · ${tile.account.accountEmail ?? tile.account.accountLabel}`
											: tile.name,
										tile.window
									)}
								{:else}
									<span class="flex-1 truncate">{tile.name}</span>
									<span class="shrink-0 font-medium tabular-nums {textTone[tile.level]}">
										{tile.amount}
									</span>
								{/if}
							</div>
						{/each}
						{@render cardFooter(usageHref, '')}
					{/snippet}
				</RailTile>
			{/if}
		</div>
	{/if}
</div>
