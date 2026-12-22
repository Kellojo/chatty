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
	import EmptyState from '$lib/components/app/EmptyState.svelte';
	import ProviderIcon from '$lib/components/app/ProviderIcon.svelte';
	import { resolveProviderBrand, type Brand } from '$lib/provider-brand.js';
	import { LOW_BALANCE_USD } from '$lib/components/app/usage/usage.js';
	import { PROVIDER_PRESETS, type ProviderPreset } from '$lib/provider-presets.js';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	type ProviderType = 'anthropic' | 'openai-compatible';
	type StaleModel = { id: string; modelId: string; displayName: string };
	type Balance = Awaited<PageData['balances']>[string];

	/** Shown when the streamed balances never arrive (e.g. the connection dropped). */
	const LOAD_FAILED: Balance = { scope: 'error', message: "couldn't load", keyProblem: false };

	let addOpen = $state(false);
	let addPreset = $state(PROVIDER_PRESETS[0]);
	let addName = $state('');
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
	const editing = $derived(data.providers.find((p) => p.id === editId));

	let deleteId = $state<string | null>(null);
	let syncingIds = $state<string[]>([]);
	let deleteBusy = $state(false);

	// Models a sync found stored locally but no longer offered by the provider.
	let staleProviderName = $state('');
	let staleModels = $state<StaleModel[]>([]);
	let staleSelected = $state<string[]>([]);
	let staleBusy = $state(false);

	// A fixed locale, so the server-rendered and hydrated amounts match.
	const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

	const typeLabels: Record<ProviderType, string> = {
		anthropic: 'Anthropic API',
		'openai-compatible': 'OpenAI-compatible API'
	};

	/** Where the Anthropic API goes unless a provider sets its own URL. */
	const ANTHROPIC_URL = 'https://api.anthropic.com';

	/** Servers on the user's own machine work without a key, so a missing one isn't a problem. */
	const KEYLESS_BRANDS: ReadonlySet<Brand> = new Set(['lmstudio', 'ollama']);

	/** Fills in what the preset knows; a name the user typed is kept. */
	function applyPreset(preset: ProviderPreset) {
		if (!addName || addName === presetName(addPreset)) addName = presetName(preset);
		addBaseUrl = preset.baseUrl;
		addPreset = preset;
	}

	const presetName = (preset: ProviderPreset) => (preset.id === 'custom' ? '' : preset.label);

	function openAdd() {
		addName = '';
		applyPreset(PROVIDER_PRESETS[0]);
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
				type: addPreset.type,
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

{#snippet balanceLabel(balance: Balance)}
	{#if balance.scope === 'error'}
		<!-- Amber only when the key needs fixing; an outage or timeout passes on its own. -->
		<span class={balance.keyProblem ? 'text-amber-700 dark:text-amber-400' : undefined}
			>Balance: {balance.message}</span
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

{#snippet presetLabel(preset: ProviderPreset)}
	<span class="flex min-w-0 items-center gap-2">
		{#if preset.brand}<ProviderIcon
				brand={preset.brand}
				decorative
				class="size-4 shrink-0"
			/>{:else}<PlugIcon class="size-4 shrink-0" />{/if}
		{preset.label}
	</span>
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
		<EmptyState
			icon={PlugIcon}
			title="No providers yet"
			description="Connect a cloud service or a local server to start chatting."
		>
			<Button size="sm" onclick={openAdd}><PlusIcon class="size-4" />Add provider</Button>
		</EmptyState>
	{:else}
		<ul class="divide-y divide-border/60" aria-label="Providers">
			{#each data.providers as provider (provider.id)}
				{@const brand = resolveProviderBrand(provider)}
				{@const endpoint =
					provider.baseUrl ?? (provider.type === 'anthropic' ? ANTHROPIC_URL : undefined)}
				<SettingsListItem
					title={provider.name}
					muted={!provider.enabled}
					onclick={() => openEdit(provider)}
				>
					{#snippet leading()}
						{#if brand}<ProviderIcon {brand} class="size-4" />{:else}<PlugIcon
								class="size-4"
							/>{/if}
					{/snippet}
					{#snippet meta()}
						<span class="flex min-w-0 items-center gap-1">
							{#if provider.allowPrivate}
								<span
									class="shrink-0 text-emerald-700 dark:text-emerald-400"
									title="Can process private data"
									><ShieldCheckIcon class="size-3.5" /><span class="sr-only"
										>Can process private data</span
									></span
								>
							{/if}
							<span class="truncate" title={endpoint}
								>{endpoint?.replace(/^https:\/\//, '') ?? typeLabels[provider.type]}</span
							>
						</span>
					{/snippet}
					<!-- Only rows with something to report get this line, so they stand out in the list. -->
					{#if data.balanceIds.includes(provider.id)}
						<p class="text-xs text-muted-foreground" aria-live="polite">
							{#await data.balances}
								<span class="inline-block h-3 w-16 animate-pulse rounded bg-muted align-middle"
									><span class="sr-only">Loading balance</span></span
								>
							{:then balances}
								{@render balanceLabel(balances[provider.id] ?? LOAD_FAILED)}
							{:catch}
								{@render balanceLabel(LOAD_FAILED)}
							{/await}
						</p>
					{:else if !provider.hasApiKey && !(brand && KEYLESS_BRANDS.has(brand))}
						<p class="text-xs text-amber-700 dark:text-amber-400">No API key</p>
					{/if}
					{#snippet trailing()}
						<!-- Phones sync from the row's menu, which leaves the name more room. -->
						{@const syncing = syncingIds.includes(provider.id)}
						<Button
							variant="ghost"
							size="icon-sm"
							class="text-muted-foreground max-sm:hidden"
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
				<Label for="add-preset">Provider</Label>
				<Select.Root
					type="single"
					value={addPreset.id}
					onValueChange={(id) => {
						const preset = PROVIDER_PRESETS.find((p) => p.id === id);
						if (preset) applyPreset(preset);
					}}
				>
					<Select.Trigger id="add-preset" class="w-full">
						{@render presetLabel(addPreset)}
					</Select.Trigger>
					<Select.Content>
						{#each PROVIDER_PRESETS as preset (preset.id)}
							<Select.Item value={preset.id} label={preset.label}>
								{@render presetLabel(preset)}
							</Select.Item>
						{/each}
					</Select.Content>
				</Select.Root>
			</div>
			{#if addPreset.type === 'openai-compatible'}
				<div class="flex flex-col gap-2">
					<Label for="add-baseurl">Base URL</Label>
					<Input
						id="add-baseurl"
						bind:value={addBaseUrl}
						placeholder="https://api.example.com/v1"
						required
					/>
				</div>
			{/if}
			<div class="flex flex-col gap-2">
				<div class="flex items-baseline justify-between gap-2">
					<Label for="add-apikey">API key {addPreset.keyUrl ? '' : '(optional)'}</Label>
					{#if addPreset.keyUrl}
						<a
							class="text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground"
							href={addPreset.keyUrl}
							target="_blank"
							rel="external noreferrer">Get a key</a
						>
					{/if}
				</div>
				<Input id="add-apikey" type="password" bind:value={addApiKey} autocomplete="off" />
			</div>
			<div class="flex flex-col gap-2">
				<Label for="add-name">Name</Label>
				<Input id="add-name" bind:value={addName} required maxlength={100} />
			</div>
			<ProviderPrivacyField
				id="add-allow-private"
				bind:checked={addAllowPrivate}
				type={addPreset.type}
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
			<Dialog.Title>Edit {editing?.name ?? 'provider'}</Dialog.Title>
			<Dialog.Description>{typeLabels[editType]}. Keys are encrypted at rest.</Dialog.Description>
		</Dialog.Header>
		<form onsubmit={submitEdit} class="flex flex-col gap-4">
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
					placeholder={editing?.hasApiKey ? 'Leave empty to keep the current key' : 'No key set'}
				/>
			</div>
			<div class="flex flex-col gap-2">
				<Label for="edit-name">Name</Label>
				<Input id="edit-name" bind:value={editName} required maxlength={100} />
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
