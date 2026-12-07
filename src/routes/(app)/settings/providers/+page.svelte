<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Input } from '$lib/components/ui/input/index.js';
	import { Label } from '$lib/components/ui/label/index.js';
	import { Switch } from '$lib/components/ui/switch/index.js';
	import * as Dialog from '$lib/components/ui/dialog/index.js';
	import * as Select from '$lib/components/ui/select/index.js';
	import { resolve } from '$app/paths';
	import PencilIcon from '@lucide/svelte/icons/pencil';
	import PlugIcon from '@lucide/svelte/icons/plug';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import RefreshCwIcon from '@lucide/svelte/icons/refresh-cw';
	import ShieldCheckIcon from '@lucide/svelte/icons/shield-check';
	import Trash2Icon from '@lucide/svelte/icons/trash-2';
	import SettingsHeader from '$lib/components/app/settings/SettingsHeader.svelte';
	import SettingsSection from '$lib/components/app/settings/SettingsSection.svelte';
	import SettingsListItem from '$lib/components/app/settings/SettingsListItem.svelte';
	import RowMenu from '$lib/components/app/settings/RowMenu.svelte';
	import ProviderPrivacyField from '$lib/components/app/settings/ProviderPrivacyField.svelte';
	import ProviderTrustBanner from '$lib/components/app/settings/ProviderTrustBanner.svelte';
	import ProviderIcon from '$lib/components/app/ProviderIcon.svelte';
	import { resolveProviderBrand } from '$lib/provider-brand.js';
	import { PROVIDER_PRESETS, type ProviderPreset } from '$lib/provider-presets.js';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	type ProviderType = 'anthropic' | 'openai-compatible';
	type StaleModel = { id: string; modelId: string; displayName: string };
	type Balance = Awaited<PageData['balances']>[string];

	/** Shown when the streamed balances never arrive (e.g. the connection dropped). */
	const LOAD_FAILED: Balance = { scope: 'error', message: "couldn't load", keyProblem: false };

	let addOpen = $state(false);
	let addName = $state('');
	let addType = $state<ProviderType>('anthropic');
	let addBaseUrl = $state('');
	let addApiKey = $state('');
	let addAllowPrivate = $state(false);
	let addBusy = $state(false);

	let editId = $state<string | null>(null);
	let editName = $state('');
	let editType = $state<ProviderType>('anthropic');
	let editBaseUrl = $state('');
	let editApiKey = $state('');
	let editAllowPrivate = $state(false);
	let editWasAllowed = $state(false);
	let editBusy = $state(false);

	let deleteId = $state<string | null>(null);
	let syncingIds = $state<string[]>([]);
	let deleteBusy = $state(false);

	// Models a sync found stored locally but no longer offered by the provider.
	let staleProviderName = $state('');
	let staleModels = $state<StaleModel[]>([]);
	let staleSelected = $state<string[]>([]);
	let staleBusy = $state(false);

	/** Below this the balance turns amber: a few long chats can use it up. */
	const LOW_BALANCE_USD = 1;
	// A fixed locale, so the server-rendered and hydrated amounts match.
	const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

	const typeLabels: Record<ProviderType, string> = {
		anthropic: 'Anthropic',
		'openai-compatible': 'OpenAI-compatible'
	};

	// The dialog's type select covers Anthropic; presets fill in OpenAI-compatible URLs.
	const presets: Record<string, ProviderPreset> = Object.fromEntries(
		[...PROVIDER_PRESETS]
			.filter((preset) => preset.type === 'openai-compatible')
			.sort((a, b) => Number(b.id === 'custom') - Number(a.id === 'custom'))
			.map((preset) => [preset.id, preset])
	);

	let addPreset = $state('custom');

	function applyPreset(presetKey: string) {
		addPreset = presetKey;
		if (presetKey !== 'custom') {
			addBaseUrl = presets[presetKey].baseUrl;
			if (!addName) addName = presets[presetKey].label;
		}
	}

	function openAdd() {
		addName = '';
		addType = 'anthropic';
		addPreset = 'custom';
		addBaseUrl = '';
		addApiKey = '';
		addAllowPrivate = false;
		addOpen = true;
	}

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

	async function submitAdd(event: SubmitEvent) {
		event.preventDefault();
		addBusy = true;
		try {
			await api('/api/providers', 'POST', {
				name: addName,
				type: addType,
				baseUrl: addBaseUrl || null,
				apiKey: addApiKey || null,
				allowPrivate: addAllowPrivate
			});
			toast.success(`Provider "${addName}" added`);
			addOpen = false;
			await invalidateAll();
		} catch (e) {
			toast.error(e instanceof Error ? e.message : 'Failed to add provider');
		} finally {
			addBusy = false;
		}
	}

	function openEdit(provider: PageData['providers'][number]) {
		editId = provider.id;
		editName = provider.name;
		editType = provider.type;
		editBaseUrl = provider.baseUrl ?? '';
		editApiKey = '';
		editAllowPrivate = provider.allowPrivate;
		editWasAllowed = provider.allowPrivate;
	}

	async function submitEdit(event: SubmitEvent) {
		event.preventDefault();
		if (!editId) return;
		editBusy = true;
		try {
			await api(`/api/providers/${editId}`, 'PATCH', {
				name: editName,
				baseUrl: editBaseUrl || null,
				allowPrivate: editAllowPrivate,
				...(editApiKey ? { apiKey: editApiKey } : {})
			});
			toast.success('Provider updated');
			editId = null;
			await invalidateAll();
		} catch (e) {
			toast.error(e instanceof Error ? e.message : 'Failed to update provider');
		} finally {
			editBusy = false;
		}
	}

	async function toggleEnabled(id: string, enabled: boolean) {
		try {
			await api(`/api/providers/${id}`, 'PATCH', { enabled });
			await invalidateAll();
		} catch (e) {
			toast.error(e instanceof Error ? e.message : 'Failed to update provider');
		}
	}

	async function fetchModels(id: string, name: string) {
		if (syncingIds.includes(id)) return;
		syncingIds = [...syncingIds, id];
		const promise = api(`/api/providers/${id}/fetch-models`, 'POST')
			.then(async (res) => {
				const result = (await res.json()) as { added: number; total: number; stale: StaleModel[] };
				await invalidateAll();
				if (result.stale.length > 0) {
					staleProviderName = name;
					staleModels = result.stale;
					staleSelected = result.stale.map((m) => m.id);
				}
				const parts = [`${result.total} models found`, `${result.added} new`];
				if (result.stale.length > 0) parts.push(`${result.stale.length} no longer available`);
				return parts.join(', ');
			})
			.catch((e: unknown) => {
				throw e instanceof Error ? e : new Error('Failed to sync models');
			})
			.finally(() => {
				syncingIds = syncingIds.filter((syncing) => syncing !== id);
			});
		toast.promise(promise, {
			loading: `Syncing models from ${name}…`,
			success: (msg) => msg,
			error: (e: unknown) => (e instanceof Error ? e.message : 'Failed to sync models')
		});
	}

	function toggleStale(id: string, checked: boolean) {
		staleSelected = checked
			? [...staleSelected, id]
			: staleSelected.filter((selected) => selected !== id);
	}

	async function removeStale() {
		staleBusy = true;
		const ids = [...staleSelected];
		const results = await Promise.allSettled(
			ids.map((id) => api(`/api/models/${encodeURIComponent(id)}`, 'DELETE'))
		);
		const failed = results.filter((r) => r.status === 'rejected').length;
		const removed = ids.length - failed;
		if (removed > 0) toast.success(`Removed ${removed} model${removed === 1 ? '' : 's'}`);
		if (failed > 0) toast.error(`Failed to remove ${failed} model${failed === 1 ? '' : 's'}`);
		staleBusy = false;
		staleModels = [];
		await invalidateAll();
	}

	async function confirmDelete() {
		if (!deleteId) return;
		deleteBusy = true;
		try {
			await api(`/api/providers/${deleteId}`, 'DELETE');
			toast.success('Provider deleted');
			deleteId = null;
			await invalidateAll();
		} catch (e) {
			toast.error(e instanceof Error ? e.message : 'Failed to delete provider');
		} finally {
			deleteBusy = false;
		}
	}
</script>

<svelte:head><title>Providers · Settings · Chatty</title></svelte:head>

<!-- Svelte trims whitespace at block edges, so a bare " · " would lose its trailing space: the
	space before comes from the surrounding markup, the margin stands in for the one after. On
	phones each item gets its own line instead, so no line starts with a stray "·". -->
{#snippet separator()}<span class="mr-1 max-sm:hidden" aria-hidden="true">·</span>{/snippet}

{#snippet balanceLabel(balance: Balance)}
	{#if balance.scope === 'error'}
		<!-- Amber only when the key needs fixing; an outage or timeout passes on its own. -->
		<span class={balance.keyProblem ? 'text-amber-700 dark:text-amber-400' : undefined}
			>Balance unavailable: {balance.message}</span
		>
	{:else if balance.remaining !== null}
		<!-- "Low" means the account running dry; a key's own limit is a cap the admin chose. -->
		{@const low = balance.scope === 'account' && balance.remaining < LOW_BALANCE_USD}
		<span
			class="font-medium tabular-nums {low
				? 'text-amber-700 dark:text-amber-400'
				: 'text-foreground'}">{usd.format(balance.remaining)} left{low ? ' (low)' : ''}</span
		>
		{#if balance.scope === 'key'}<span>on this key</span>{/if}
	{:else if balance.scope === 'key'}
		<!-- The key has no spending limit and the account can't be read: usage is all there is. -->
		<span class="text-foreground tabular-nums">{usd.format(balance.used)} used</span>
		<span>(key has no limit)</span>
	{/if}
{/snippet}

<SettingsHeader title="Providers">
	{#snippet description()}
		LLM APIs Chatty can call. Sync a provider's models, then choose which to offer in
		<a class="underline underline-offset-4 hover:text-foreground" href={resolve('/settings/models')}
			>Models</a
		>.
	{/snippet}
	{#snippet actions()}
		<!-- The empty state below has its own button; one is enough. -->
		{#if data.providers.length > 0}
			<Button onclick={openAdd}><PlusIcon class="size-4" />Add provider</Button>
		{/if}
	{/snippet}
</SettingsHeader>

{#if data.privateData.enabled}
	<ProviderTrustBanner providers={data.providers} />
{/if}

<SettingsSection flush>
	{#if data.providers.length === 0}
		<div class="flex flex-col items-center gap-3 px-6 py-10 text-center">
			<div
				class="flex size-10 items-center justify-center rounded-xl bg-muted text-muted-foreground"
			>
				<PlugIcon class="size-5" />
			</div>
			<div class="flex flex-col gap-1">
				<p class="text-sm font-medium">No providers yet</p>
				<p class="text-sm text-muted-foreground">
					Connect Anthropic, OpenAI, OpenRouter or a local server to start chatting.
				</p>
			</div>
			<Button size="sm" onclick={openAdd}><PlusIcon class="size-4" />Add provider</Button>
		</div>
	{:else}
		<ul class="divide-y divide-border/60" aria-label="Providers">
			{#each data.providers as provider (provider.id)}
				{@const brand = resolveProviderBrand(provider)}
				<SettingsListItem
					title={provider.name}
					muted={!provider.enabled}
					onclick={() => openEdit(provider)}
				>
					{#snippet badges()}
						{#if provider.allowPrivate}
							<span class="text-emerald-700 dark:text-emerald-400" title="Can process private data"
								><ShieldCheckIcon class="size-3.5" /><span class="sr-only"
									>Can process private data</span
								></span
							>
						{/if}
					{/snippet}
					{#snippet leading()}
						{#if brand}<ProviderIcon {brand} class="size-4" />{:else}<PlugIcon
								class="size-4"
							/>{/if}
					{/snippet}
					{#snippet meta()}
						{@const hasBalance = data.balanceIds.includes(provider.id)}
						<!-- Phones have room for two meta lines: an OpenRouter row spends them on the balance
							(its icon and URL already say what it is), so an error's reason isn't cut off. -->
						<span class={hasBalance ? 'max-sm:hidden' : undefined}>{typeLabels[provider.type]}</span
						>
						{#if !provider.hasApiKey}
							<span class="inline-block max-sm:block"
								>{@render separator()}<span class="text-amber-700 dark:text-amber-400"
									>No API key</span
								></span
							>
						{/if}
						{#if hasBalance}
							<!-- inline-block: when the line wraps, the "·" moves down with its item. -->
							<span class="inline-block max-sm:block" aria-live="polite"
								>{@render separator()}{#await data.balances}
									<span class="inline-block h-3 w-16 animate-pulse rounded bg-muted align-middle"
										><span class="sr-only">Loading balance</span></span
									>
								{:then balances}
									{@render balanceLabel(balances[provider.id] ?? LOAD_FAILED)}
								{:catch}
									{@render balanceLabel(LOAD_FAILED)}
								{/await}</span
							>
						{/if}
					{/snippet}
					<p
						class="min-w-0 truncate text-xs text-muted-foreground {provider.baseUrl
							? 'font-mono'
							: ''}"
						title={provider.baseUrl ?? undefined}
					>
						{provider.baseUrl ?? 'Default endpoint'}
					</p>
					{#snippet trailing()}
						{@const syncing = syncingIds.includes(provider.id)}
						<Button
							variant="ghost"
							size="icon-sm"
							class="text-muted-foreground"
							title={provider.enabled ? 'Sync models' : 'Enable the provider to sync models'}
							aria-label="Sync models from {provider.name}"
							disabled={!provider.enabled || syncing}
							onclick={() => fetchModels(provider.id, provider.name)}
						>
							<RefreshCwIcon class="size-4 {syncing ? 'animate-spin' : ''}" />
						</Button>
						<Switch
							checked={provider.enabled}
							aria-label="Enable {provider.name}"
							onCheckedChange={(checked) => toggleEnabled(provider.id, checked)}
						/>
						<RowMenu
							label="Actions for {provider.name}"
							items={[
								{ label: 'Edit', icon: PencilIcon, onSelect: () => openEdit(provider) },
								{
									label: 'Sync models',
									icon: RefreshCwIcon,
									disabled: !provider.enabled || syncingIds.includes(provider.id),
									onSelect: () => fetchModels(provider.id, provider.name)
								},
								'separator',
								{
									label: 'Delete',
									icon: Trash2Icon,
									destructive: true,
									onSelect: () => (deleteId = provider.id)
								}
							]}
						/>
					{/snippet}
				</SettingsListItem>
			{/each}
		</ul>
	{/if}
</SettingsSection>

<Dialog.Root bind:open={addOpen}>
	<Dialog.Content>
		<Dialog.Header>
			<Dialog.Title>Add provider</Dialog.Title>
			<Dialog.Description
				>Connect an LLM provider. API keys are encrypted at rest.</Dialog.Description
			>
		</Dialog.Header>
		<form onsubmit={submitAdd} class="flex flex-col gap-4">
			<div class="flex flex-col gap-2">
				<Label for="add-name">Name</Label>
				<Input id="add-name" bind:value={addName} required maxlength={100} />
			</div>
			<div class="flex flex-col gap-2">
				<Label>Type</Label>
				<Select.Root type="single" bind:value={addType}>
					<Select.Trigger class="w-full">{typeLabels[addType]}</Select.Trigger>
					<Select.Content>
						<Select.Item value="anthropic">{typeLabels.anthropic}</Select.Item>
						<Select.Item value="openai-compatible">{typeLabels['openai-compatible']}</Select.Item>
					</Select.Content>
				</Select.Root>
			</div>
			{#if addType === 'openai-compatible'}
				<div class="flex flex-col gap-2">
					<Label>Preset</Label>
					<Select.Root type="single" value={addPreset} onValueChange={applyPreset}>
						<Select.Trigger class="w-full">{presets[addPreset].label}</Select.Trigger>
						<Select.Content>
							{#each Object.entries(presets) as [key, preset] (key)}
								<Select.Item value={key}>{preset.label}</Select.Item>
							{/each}
						</Select.Content>
					</Select.Root>
				</div>
				<div class="flex flex-col gap-2">
					<Label for="add-baseurl">Base URL</Label>
					<Input
						id="add-baseurl"
						bind:value={addBaseUrl}
						placeholder="https://api.openai.com/v1"
						required
					/>
				</div>
			{/if}
			<div class="flex flex-col gap-2">
				<Label for="add-apikey">API key {addType === 'anthropic' ? '' : '(optional)'}</Label>
				<Input id="add-apikey" type="password" bind:value={addApiKey} autocomplete="off" />
			</div>
			<ProviderPrivacyField
				id="add-allow-private"
				bind:checked={addAllowPrivate}
				type={addType}
				baseUrl={addBaseUrl}
				name={addName}
			/>
			<Dialog.Footer>
				<Dialog.Close>
					{#snippet child({ props })}
						<Button {...props} type="button" variant="outline">Cancel</Button>
					{/snippet}
				</Dialog.Close>
				<Button type="submit" disabled={addBusy}>{addBusy ? 'Adding…' : 'Add provider'}</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>

<Dialog.Root open={editId !== null} onOpenChange={(open) => !open && (editId = null)}>
	<Dialog.Content>
		<Dialog.Header>
			<Dialog.Title
				>Edit {data.providers.find((p) => p.id === editId)?.name ?? 'provider'}</Dialog.Title
			>
			<Dialog.Description>Leave the API key blank to keep the current one.</Dialog.Description>
		</Dialog.Header>
		<form onsubmit={submitEdit} class="flex flex-col gap-4">
			<div class="flex flex-col gap-2">
				<Label for="edit-name">Name</Label>
				<Input id="edit-name" bind:value={editName} required maxlength={100} />
			</div>
			{#if editType === 'openai-compatible'}
				<div class="flex flex-col gap-2">
					<Label for="edit-baseurl">Base URL</Label>
					<Input id="edit-baseurl" bind:value={editBaseUrl} required />
				</div>
			{/if}
			<div class="flex flex-col gap-2">
				<Label for="edit-apikey">API key</Label>
				<Input
					id="edit-apikey"
					type="password"
					bind:value={editApiKey}
					autocomplete="off"
					placeholder="Leave empty to keep the current key"
				/>
			</div>
			<ProviderPrivacyField
				id="edit-allow-private"
				bind:checked={editAllowPrivate}
				type={editType}
				baseUrl={editBaseUrl}
				name={editName}
				wasAllowed={editWasAllowed}
			/>
			<Dialog.Footer>
				<Dialog.Close>
					{#snippet child({ props })}
						<Button {...props} type="button" variant="outline">Cancel</Button>
					{/snippet}
				</Dialog.Close>
				<Button type="submit" disabled={editBusy}>{editBusy ? 'Saving…' : 'Save changes'}</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>

<Dialog.Root open={deleteId !== null} onOpenChange={(open) => !open && (deleteId = null)}>
	<Dialog.Content>
		<Dialog.Header>
			<Dialog.Title
				>Delete {data.providers.find((p) => p.id === deleteId)?.name ?? 'provider'}?</Dialog.Title
			>
			<Dialog.Description>
				This also deletes all models registered for this provider. Conversations keep their history.
			</Dialog.Description>
		</Dialog.Header>
		<Dialog.Footer>
			<Button variant="outline" onclick={() => (deleteId = null)}>Cancel</Button>
			<Button variant="destructive" disabled={deleteBusy} onclick={confirmDelete}>
				{deleteBusy ? 'Deleting…' : 'Delete'}
			</Button>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>

<Dialog.Root
	open={staleModels.length > 0}
	onOpenChange={(open) => !open && !staleBusy && (staleModels = [])}
>
	<Dialog.Content>
		<Dialog.Header>
			<Dialog.Title>Models no longer available</Dialog.Title>
			<Dialog.Description>
				{staleProviderName} no longer lists {staleModels.length === 1
					? 'this model'
					: `these ${staleModels.length} models`}. Select the ones to remove. Conversations keep
				their history.
			</Dialog.Description>
		</Dialog.Header>
		<ul
			class="flex max-h-72 flex-col divide-y divide-border/60 overflow-y-auto rounded-md border"
			aria-label="Unavailable models"
		>
			{#each staleModels as model (model.id)}
				<li>
					<label class="flex cursor-pointer items-start gap-3 px-3 py-2 hover:bg-muted/50">
						<input
							type="checkbox"
							class="mt-0.5 size-4 shrink-0 accent-primary"
							checked={staleSelected.includes(model.id)}
							onchange={(e) => toggleStale(model.id, e.currentTarget.checked)}
						/>
						<span class="flex min-w-0 flex-col">
							<span class="truncate text-sm">{model.displayName}</span>
							{#if model.displayName !== model.modelId}
								<span class="truncate font-mono text-xs text-muted-foreground">{model.modelId}</span
								>
							{/if}
						</span>
					</label>
				</li>
			{/each}
		</ul>
		<Dialog.Footer>
			<Button variant="outline" disabled={staleBusy} onclick={() => (staleModels = [])}
				>Keep all</Button
			>
			<Button
				variant="destructive"
				disabled={staleBusy || staleSelected.length === 0}
				onclick={removeStale}
			>
				{staleBusy
					? 'Removing…'
					: `Remove ${staleSelected.length} model${staleSelected.length === 1 ? '' : 's'}`}
			</Button>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
