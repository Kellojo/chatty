<script lang="ts">
	import { goto, invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import { toast } from 'svelte-sonner';
	import { Badge } from '$lib/components/ui/badge/index.js';
	import { Button } from '$lib/components/ui/button/index.js';
	import KeyRoundIcon from '@lucide/svelte/icons/key-round';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import Trash2Icon from '@lucide/svelte/icons/trash-2';
	import BookOpenIcon from '@lucide/svelte/icons/book-open';
	import PencilIcon from '@lucide/svelte/icons/pencil';
	import ShieldAlertIcon from '@lucide/svelte/icons/shield-alert';
	import EmptyState from '$lib/components/app/EmptyState.svelte';
	import RowMenu from '$lib/components/app/settings/RowMenu.svelte';
	import SettingsHeader from '$lib/components/app/settings/SettingsHeader.svelte';
	import SettingsSection from '$lib/components/app/settings/SettingsSection.svelte';
	import SettingsListItem from '$lib/components/app/settings/SettingsListItem.svelte';
	import * as Tabs from '$lib/components/ui/tabs/index.js';
	import * as Dialog from '$lib/components/ui/dialog/index.js';
	import { formatDateTime, formatTimeAgo } from '$lib/datetime.js';
	import { formatSpend } from '$lib/formats.js';
	import ChartColumnIcon from '@lucide/svelte/icons/chart-column';
	import ApiKeyUsageStats from '$lib/components/app/settings/ApiKeyUsageStats.svelte';
	import ApiKeyDialog from '$lib/components/app/settings/ApiKeyDialog.svelte';
	import ApiGuides, { GUIDES, type Guide } from '$lib/components/app/settings/api/ApiGuides.svelte';
	import type { ApiScope } from '$lib/components/app/settings/api/scopes.js';
	import { defaultAccess, describeAccess, personalDataServers } from '$lib/mcp-access.js';
	import { DEFAULT_USAGE_PERIOD, type UsagePeriod } from '$lib/components/app/usage/usage.js';
	import type { ApiKey } from '$lib/types.js';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	const origin = $derived(page.url.origin);

	let keyDialogOpen = $state(false);
	/** The key the dialog edits; null creates one. */
	let editingKey = $state<ApiKey | null>(null);
	let keyPreset = $state<ApiScope>('llm:invoke');
	let deleteKeyBusy = $state<string | null>(null);
	let deleteKeyId = $state<string | null>(null);

	async function api(path: string, method: string, body?: unknown): Promise<Response> {
		const res = await fetch(path, {
			method,
			headers: body === undefined ? undefined : { 'content-type': 'application/json' },
			body: body === undefined ? undefined : JSON.stringify(body)
		});
		if (!res.ok) {
			const payload = (await res.json().catch(() => null)) as { message?: string } | null;
			throw new Error(payload?.message ?? `Request failed (${res.status})`);
		}
		return res;
	}

	/** Opens the key dialog: a new key starting with `preset`, or `key` to edit. */
	function openKeyDialog(preset: ApiScope = 'llm:invoke', key: ApiKey | null = null) {
		keyPreset = preset;
		editingKey = key;
		keyDialogOpen = true;
	}

	/** The second line under a key: its recent use and, for the gateway, what it may use. */
	function detailLabel(key: ApiKey): string {
		return [usageLabel(key), key.scopes.includes('mcp:use') ? accessLabel(key) : null]
			.filter(Boolean)
			.join(' · ');
	}

	/** What a gateway key may use, for its row. */
	function accessLabel(key: ApiKey): string {
		const servers = data.gateway.servers;
		return `MCP: ${describeAccess(key.mcpAccess ?? defaultAccess(servers), servers)}${key.mcpAccess ? '' : ' (defaults)'}`;
	}

	/** Gateway keys that let another app read past chats or memory, with what they grant. */
	const personalDataKeys = $derived(
		data.apiKeys
			.filter((key) => key.scopes.includes('mcp:use'))
			.map((key) => ({
				key,
				servers: personalDataServers(
					key.mcpAccess ?? defaultAccess(data.gateway.servers),
					data.gateway.servers
				)
			}))
			.filter((entry) => entry.servers.length > 0)
	);

	/** A key's recent requests and spend; null when it sat idle (its last use shows on the row). */
	function usageLabel(key: ApiKey): string | null {
		const usage = data.keyUsage[key.id];
		const toolCalls = data.gateway.usage.byKey[key.id]?.calls ?? 0;
		const window = `the last ${data.keyUsageDays} days`;
		if (!usage) return toolCalls ? `${toolCallsLabel(toolCalls)} in ${window}` : null;
		const parts = [
			`${usage.requests.toLocaleString()} ${usage.requests === 1 ? 'request' : 'requests'}`
		];
		if (usage.runs) parts.push(`${usage.runs} agent ${usage.runs === 1 ? 'run' : 'runs'}`);
		if (usage.pricedRequests) {
			const lower = usage.pricedRequests < usage.requests ? '+' : '';
			parts.push(`${formatSpend(usage.costUsd)}${lower}`);
		}
		if (toolCalls) parts.push(toolCallsLabel(toolCalls));
		return `${parts.join(' · ')} in ${window}`;
	}

	function toolCallsLabel(calls: number): string {
		return `${calls.toLocaleString()} MCP tool ${calls === 1 ? 'call' : 'calls'}`;
	}

	const TABS = ['keys', 'guides', 'statistics'] as const;
	type Tab = (typeof TABS)[number];
	const asTab = (value: string | null): Tab => TABS.find((tab) => tab === value) ?? 'keys';
	// The tab, guide and statistics period live in the URL, so a reload or a shared link keeps them.
	const activeTab = $derived.by<Tab>(() => {
		const { searchParams } = page.url;
		// Older links: the MCP gateway had its own tab, and guides sat under the keys.
		if (searchParams.get('tab') === 'mcp') return 'guides';
		if (!searchParams.has('tab') && searchParams.has('guide')) return 'guides';
		return asTab(searchParams.get('tab'));
	});
	const activeGuide = $derived<Guide>(
		page.url.searchParams.get('tab') === 'mcp'
			? 'mcp'
			: (GUIDES.find((g) => g === page.url.searchParams.get('guide')) ?? 'inference')
	);

	/** This page with `updates` applied to its query (defaults drop the param). */
	function navigate(updates: { tab?: Tab; guide?: Guide; period?: UsagePeriod }) {
		// A throwaway copy for building one href, not reactive state.
		// eslint-disable-next-line svelte/prefer-svelte-reactivity
		const params = new URLSearchParams(page.url.searchParams);
		params.set('tab', updates.tab ?? activeTab);
		params.set('guide', updates.guide ?? activeGuide);
		if (updates.period) params.set('period', updates.period);
		if (params.get('tab') !== 'guides' || params.get('guide') === 'inference')
			params.delete('guide');
		if (params.get('tab') === 'keys') params.delete('tab');
		if (params.get('period') === DEFAULT_USAGE_PERIOD) params.delete('period');
		const qs = params.toString();
		// The resolved path of this page plus its own query.
		// eslint-disable-next-line svelte/no-navigation-without-resolve
		void goto(`${resolve('/settings/api')}${qs ? `?${qs}` : ''}`, {
			keepFocus: true,
			noScroll: true,
			replaceState: true
		});
	}

	function selectTab(value: string) {
		navigate({ tab: asTab(value) });
	}

	async function confirmDeleteKey() {
		if (!deleteKeyId || deleteKeyBusy) return;
		deleteKeyBusy = deleteKeyId;
		try {
			await api(`/api/api-keys/${deleteKeyId}`, 'DELETE');
			toast.success('API key deleted');
			deleteKeyId = null;
			await invalidateAll();
		} catch (e) {
			toast.error(e instanceof Error ? e.message : 'Failed to delete API key');
		} finally {
			deleteKeyBusy = null;
		}
	}
</script>

<svelte:head><title>API · Settings · Chatty</title></svelte:head>

<SettingsHeader
	title="API"
	description="Use your models, tools and agents from other apps. Keys act as you, so treat them like passwords."
>
	{#snippet actions()}
		<!-- The empty state below has its own button; one is enough. -->
		{#if data.apiKeys.length > 0 || activeTab !== 'keys'}
			<Button onclick={() => openKeyDialog()}><PlusIcon class="size-4" />Create key</Button>
		{/if}
	{/snippet}
</SettingsHeader>

<Tabs.Root value={activeTab} onValueChange={selectTab} class="gap-6">
	<Tabs.List class="self-start">
		<Tabs.Trigger value="keys"><KeyRoundIcon class="size-4" aria-hidden="true" />Keys</Tabs.Trigger>
		<Tabs.Trigger value="guides">
			<BookOpenIcon class="size-4" aria-hidden="true" />Setup guides
		</Tabs.Trigger>
		<Tabs.Trigger value="statistics">
			<ChartColumnIcon class="size-4" aria-hidden="true" />Statistics
		</Tabs.Trigger>
	</Tabs.List>
	<Tabs.Content value="keys">
		<SettingsSection flush>
			{#if data.apiKeys.length === 0}
				<EmptyState
					icon={KeyRoundIcon}
					title="No API keys yet"
					description="Create one to start agent runs, call models or use Chatty's tools from other apps."
				>
					<Button size="sm" onclick={() => openKeyDialog()}>
						<PlusIcon class="size-4" />Create key
					</Button>
					<Button size="sm" variant="outline" onclick={() => selectTab('guides')}>
						Setup guides
					</Button>
				</EmptyState>
			{:else}
				{#if personalDataKeys.length > 0}
					<div
						role="note"
						class="mx-(--card-spacing) mt-2 mb-3 flex items-start gap-2 rounded-xl bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300"
					>
						<ShieldAlertIcon class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
						<p>
							{personalDataKeys.length === 1
								? 'One key lets'
								: `${personalDataKeys.length} keys let`}
							another app read your past chats or memory ({personalDataKeys
								.map((e) => `${e.key.label}: ${e.servers.join(', ')}`)
								.join('; ')}). New keys leave these out unless you pick them. Private chats and
							notes are never shared through a key.
						</p>
					</div>
				{/if}
				<ul class="divide-y divide-border/60" aria-label="API keys">
					{#each data.apiKeys as key (key.id)}
						<SettingsListItem title={key.label} onclick={() => openKeyDialog('llm:invoke', key)}>
							{#snippet leading()}<KeyRoundIcon class="size-4" />{/snippet}
							{#snippet badges()}
								<!-- Phones keep the chips together on their own line under the label. -->
								<span class="flex flex-wrap gap-1 max-sm:w-full">
									{#each key.scopes as scope (scope)}
										<Badge variant="secondary" class="font-mono font-normal">{scope}</Badge>
									{/each}
									{#if key.oauthClient}
										<Badge variant="outline" class="font-normal text-muted-foreground"
											>Signed in · {key.oauthClient}</Badge
										>
									{/if}
								</span>
							{/snippet}
							{#snippet meta()}
								{#if key.lastUsedAt}
									<span title={formatDateTime(key.lastUsedAt, data.timeFormat)}
										>Last used {formatTimeAgo(key.lastUsedAt)}</span
									>
								{:else}
									Never used
								{/if}
								·
								<span title={formatDateTime(key.createdAt, data.timeFormat)}
									>Created {formatTimeAgo(key.createdAt)}</span
								>
							{/snippet}
							{@const detail = detailLabel(key)}
							{#if detail}
								<p class="text-xs text-muted-foreground sm:truncate" title={detail}>
									{detail}
								</p>
							{/if}
							{#snippet trailing()}
								<RowMenu
									label="Actions for {key.label}"
									items={[
										{
											label: 'Edit',
											icon: PencilIcon,
											onSelect: () => openKeyDialog('llm:invoke', key)
										},
										'separator',
										{
											label: 'Delete',
											icon: Trash2Icon,
											destructive: true,
											disabled: deleteKeyBusy !== null,
											onSelect: () => (deleteKeyId = key.id)
										}
									]}
								/>
							{/snippet}
						</SettingsListItem>
					{/each}
				</ul>
			{/if}
		</SettingsSection>
	</Tabs.Content>
	<Tabs.Content value="guides">
		<ApiGuides
			guide={activeGuide}
			onGuideChange={(guide) => navigate({ guide })}
			{origin}
			keys={data.apiKeys}
			gateway={data.gateway}
			agents={data.agents}
			isAdmin={data.user.role === 'admin'}
			onCreateKey={(scope) => openKeyDialog(scope)}
			onEditKey={(key) => openKeyDialog('llm:invoke', key)}
		/>
	</Tabs.Content>
	<Tabs.Content value="statistics">
		<ApiKeyUsageStats
			stats={data.stats}
			period={data.stats.period}
			keys={data.apiKeys}
			onPeriodChange={(period) => navigate({ period })}
		/>
	</Tabs.Content>
</Tabs.Root>

<ApiKeyDialog
	bind:open={keyDialogOpen}
	key={editingKey}
	preset={keyPreset}
	servers={data.gateway.servers}
	onSaved={() => invalidateAll()}
/>

<Dialog.Root open={deleteKeyId !== null} onOpenChange={(open) => !open && (deleteKeyId = null)}>
	<Dialog.Content>
		<Dialog.Header>
			<Dialog.Title
				>Delete key {data.apiKeys.find((k) => k.id === deleteKeyId)?.label ?? ''}?</Dialog.Title
			>
			<Dialog.Description>
				Any service using this key will immediately lose access. This cannot be undone.
			</Dialog.Description>
		</Dialog.Header>
		<Dialog.Footer>
			<Button variant="outline" onclick={() => (deleteKeyId = null)}>Cancel</Button>
			<Button variant="destructive" disabled={deleteKeyBusy !== null} onclick={confirmDeleteKey}>
				{deleteKeyBusy === deleteKeyId ? 'Deleting…' : 'Delete'}
			</Button>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
