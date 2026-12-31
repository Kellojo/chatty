<script lang="ts">
	import { invalidate } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { toast } from 'svelte-sonner';
	import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
	import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
	import RefreshCwIcon from '@lucide/svelte/icons/refresh-cw';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import SettingsHeader from '$lib/components/app/settings/SettingsHeader.svelte';
	import SettingsListItem from '$lib/components/app/settings/SettingsListItem.svelte';
	import SettingsRow from '$lib/components/app/settings/SettingsRow.svelte';
	import SettingsSection from '$lib/components/app/settings/SettingsSection.svelte';
	import SizeBars from '$lib/components/app/settings/SizeBars.svelte';
	import { Badge } from '$lib/components/ui/badge/index.js';
	import { Button } from '$lib/components/ui/button/index.js';
	import * as Card from '$lib/components/ui/card/index.js';
	import { formatDateTime, formatTimeAgo } from '$lib/datetime.js';
	import { formatBytes, formatUptime } from '$lib/formats.js';
	import { worstLevel, type HealthLevel, type IntegrityResult } from '$lib/health.js';
	import { streamed } from '$lib/state/streamed.svelte.js';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	const healthData = streamed(() => data.health);
	const storageData = streamed(() => data.storage);
	const health = $derived(healthData.current);
	const storage = $derived(storageData.current);

	const attention = $derived(health?.checks.filter((c) => c.level !== 'ok') ?? []);
	/** What needs attention first, else in the order the server lists them. */
	const checks = $derived(
		health ? [...attention, ...health.checks.filter((c) => c.level === 'ok')] : []
	);
	const summary = $derived(
		attention.length === 0
			? 'Everything looks good'
			: `${attention.length} ${attention.length === 1 ? 'thing needs' : 'things need'} attention`
	);

	const tiles = $derived(
		health
			? [
					{
						label: 'Database',
						value: formatBytes(health.database.bytes),
						note: `${formatBytes(health.database.freeBytes)} of it reusable`
					},
					{
						label: 'Disk space left',
						value: health.disk ? formatBytes(health.disk.freeBytes) : '—',
						note: health.disk ? `of ${formatBytes(health.disk.totalBytes)}` : 'Unknown'
					},
					{
						label: 'Memory in use',
						value: formatBytes(health.memory.usedBytes),
						note: health.memory.limitBytes
							? `of ${formatBytes(health.memory.limitBytes)}`
							: 'No limit set'
					},
					{
						label: 'Running for',
						value: formatUptime(health.checkedAt - health.startedAt),
						note: `since ${formatDateTime(health.startedAt, data.timeFormat)}`
					}
				]
			: []
	);

	const details = $derived(
		health
			? [
					['Chatty', health.system.version],
					['Node.js', health.system.node],
					['SQLite', health.system.sqlite],
					['System', health.system.platform],
					['Time zone', health.system.timeZone],
					[
						'Database schema',
						`${health.database.schemaVersion}${
							health.database.migratedAt
								? `, applied ${formatDateTime(health.database.migratedAt, data.timeFormat)}`
								: ''
						}`
					],
					['Write-ahead log', formatBytes(health.database.walBytes)]
				]
			: []
	);
	const activity = $derived(
		health
			? [
					{ label: 'Replies being written', count: health.activity.replies },
					{ label: 'Agent runs in progress', count: health.activity.agentRuns },
					{ label: 'Model requests in progress', count: health.activity.modelRequests }
				]
			: []
	);

	let refreshing = $state(false);
	async function refresh() {
		refreshing = true;
		try {
			await invalidate('settings:health');
		} finally {
			refreshing = false;
		}
	}
	const busy = $derived(refreshing || healthData.pending);

	let checkingIntegrity = $state(false);
	async function checkIntegrity() {
		checkingIntegrity = true;
		try {
			const res = await fetch('/api/settings/health/integrity', { method: 'POST' });
			if (!res.ok) throw new Error('The integrity check could not run');
			const result = (await res.json()) as IntegrityResult;
			if (result.ok) toast.success('No damage found in the database');
			else toast.error('The database is damaged');
			await refresh();
		} catch (e) {
			toast.error(e instanceof Error ? e.message : 'The integrity check could not run');
		} finally {
			checkingIntegrity = false;
		}
	}
</script>

<svelte:head><title>Health · Settings · Chatty</title></svelte:head>

{#snippet levelIcon(level: HealthLevel)}
	{#if level === 'ok'}
		<CircleCheckIcon class="size-4 text-success-foreground" aria-label="OK" />
	{:else if level === 'warning'}
		<TriangleAlertIcon class="size-4 text-warning-foreground" aria-label="Warning" />
	{:else}
		<CircleAlertIcon class="size-4 text-destructive" aria-label="Error" />
	{/if}
{/snippet}

{#snippet counts(items: { label: string; count: number }[])}
	<dl class="flex flex-col gap-2 text-sm">
		{#each items as item (item.label)}
			<div class="flex justify-between gap-4">
				<dt class="text-muted-foreground">{item.label}</dt>
				<dd class="tabular-nums">{item.count.toLocaleString('en-US')}</dd>
			</div>
		{/each}
	</dl>
{/snippet}

<SettingsHeader
	title="Health"
	description="How this Chatty server is doing: storage, services, recent failures and what it's running on."
>
	{#snippet actions()}
		<Button variant="outline" size="sm" onclick={refresh} disabled={busy}>
			<RefreshCwIcon class={busy ? 'animate-spin motion-reduce:animate-none' : ''} />
			Refresh
		</Button>
	{/snippet}
</SettingsHeader>

{#if health}
	<SettingsSection
		title={summary}
		description="Checked {formatDateTime(health.checkedAt, data.timeFormat)}"
		flush
	>
		{#snippet icon()}{@render levelIcon(worstLevel(health.checks))}{/snippet}
		<ul class="divide-y divide-border/60">
			{#each checks as check (check.id)}
				<SettingsListItem title={check.label} href={check.href && resolve(check.href)}>
					{#snippet leading()}{@render levelIcon(check.level)}{/snippet}
					{#snippet meta()}{check.detail}{/snippet}
				</SettingsListItem>
			{/each}
		</ul>
	</SettingsSection>

	<dl class="grid grid-cols-2 gap-3 lg:grid-cols-4">
		{#each tiles as tile (tile.label)}
			<Card.Root class="rounded-2xl py-4">
				<Card.Content class="flex flex-col gap-1 px-4">
					<dt class="text-sm text-muted-foreground">{tile.label}</dt>
					<dd class="text-2xl font-semibold">{tile.value}</dd>
					<dd class="text-xs text-muted-foreground">{tile.note}</dd>
				</Card.Content>
			</Card.Root>
		{/each}
	</dl>
{:else if healthData.pending}
	<p class="text-sm text-muted-foreground" role="status">Checking…</p>
{:else}
	<p class="text-sm text-destructive" role="alert">The checks could not run. Try Refresh.</p>
{/if}

<SettingsSection
	title="Storage"
	description={storage
		? `Measured ${formatTimeAgo(storage.measuredAt)}, at most every 5 minutes`
		: 'Measuring. This can take a few seconds.'}
>
	{#if storage}
		<div class="grid gap-x-10 gap-y-6 lg:grid-cols-2">
			<div class="flex min-w-0 flex-col gap-3">
				<h3 class="text-sm font-medium">In the database</h3>
				{#if storage.tables}
					<SizeBars entries={storage.tables} />
				{:else}
					<p class="text-sm text-muted-foreground">The database could not be measured.</p>
				{/if}
			</div>
			<div class="flex min-w-0 flex-col gap-3">
				<h3 class="text-sm font-medium">Files</h3>
				<SizeBars
					entries={storage.folders.map((f) => ({
						label: f.label,
						bytes: f.bytes,
						note:
							f.bytes === null
								? undefined
								: `${f.files.toLocaleString('en-US')} ${f.files === 1 ? 'file' : 'files'}`
					}))}
				/>
			</div>
		</div>
	{:else if !storageData.pending}
		<p class="text-sm text-muted-foreground">Storage could not be measured.</p>
	{/if}
	<SettingsRow label="Database integrity" class="first:border-t first:pt-4">
		{#snippet description()}
			{#if checkingIntegrity}
				Reading the whole database. You can keep using Chatty.
			{:else if health?.integrity}
				{health.integrity.ok ? 'No damage found' : 'Damage found'}, checked {formatTimeAgo(
					health.integrity.checkedAt
				)}.
			{:else}
				Not checked since the server started.
			{/if}
		{/snippet}
		<Button variant="outline" size="sm" onclick={checkIntegrity} disabled={checkingIntegrity}>
			{checkingIntegrity ? 'Checking…' : 'Check now'}
		</Button>
	</SettingsRow>
	{#if health?.integrity && !health.integrity.ok}
		<pre
			class="max-h-48 overflow-auto rounded-lg bg-muted p-3 text-xs whitespace-pre-wrap">{health.integrity.problems.join(
				'\n'
			)}</pre>
	{/if}
</SettingsSection>

{#if health}
	<div class="grid items-start gap-4 lg:grid-cols-2">
		<SettingsSection title="Contents" description="Everyone's, on this server">
			{@render counts(health.contents)}
		</SettingsSection>
		<SettingsSection title="Right now">
			{@render counts(activity)}
		</SettingsSection>
	</div>

	<SettingsSection
		title="Recent warnings and errors"
		description="The latest 50 since the server started. The full log is in the server's output."
		flush={health.problems.length > 0}
	>
		{#if health.problems.length === 0}
			<p class="text-sm text-muted-foreground">Nothing logged.</p>
		{:else}
			<ul class="max-h-112 divide-y divide-border/60 overflow-y-auto">
				{#each health.problems as problem (problem.id)}
					<li class="flex flex-col gap-1 px-(--card-spacing) py-3">
						<div class="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
							<Badge
								variant={problem.level === 'error' ? 'destructive' : 'outline'}
								class={problem.level === 'warn' ? 'text-warning-foreground' : ''}
								>{problem.level === 'error' ? 'Error' : 'Warning'}</Badge
							>
							<span>{problem.module}</span>
							<time datetime={new Date(problem.at).toISOString()}
								>{formatDateTime(problem.at, data.timeFormat)}</time
							>
						</div>
						<p class="text-sm wrap-break-word">{problem.message}</p>
						{#if problem.data}
							<code class="text-xs wrap-anywhere text-muted-foreground">{problem.data}</code>
						{/if}
					</li>
				{/each}
			</ul>
		{/if}
	</SettingsSection>

	<SettingsSection title="System">
		<dl class="flex flex-col gap-2 text-sm">
			{#each details as [label, value] (label)}
				<div class="flex justify-between gap-4">
					<dt class="shrink-0 text-muted-foreground">{label}</dt>
					<dd class="min-w-0 text-right wrap-break-word">{value}</dd>
				</div>
			{/each}
		</dl>
	</SettingsSection>
{/if}
