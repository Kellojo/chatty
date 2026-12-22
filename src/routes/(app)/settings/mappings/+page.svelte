<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { toast } from 'svelte-sonner';
	import ArrowUpIcon from '@lucide/svelte/icons/arrow-up';
	import ArrowDownIcon from '@lucide/svelte/icons/arrow-down';
	import XIcon from '@lucide/svelte/icons/x';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Input } from '$lib/components/ui/input/index.js';
	import { Label } from '$lib/components/ui/label/index.js';
	import { Switch } from '$lib/components/ui/switch/index.js';
	import * as Dialog from '$lib/components/ui/dialog/index.js';
	import PencilIcon from '@lucide/svelte/icons/pencil';
	import RouteIcon from '@lucide/svelte/icons/route';
	import ShieldCheckIcon from '@lucide/svelte/icons/shield-check';
	import ShieldOffIcon from '@lucide/svelte/icons/shield-off';
	import Trash2Icon from '@lucide/svelte/icons/trash-2';
	import SettingsHeader from '$lib/components/app/settings/SettingsHeader.svelte';
	import SettingsSection from '$lib/components/app/settings/SettingsSection.svelte';
	import SettingsListItem from '$lib/components/app/settings/SettingsListItem.svelte';
	import RowMenu from '$lib/components/app/settings/RowMenu.svelte';
	import EmptyState from '$lib/components/app/EmptyState.svelte';
	import ModelSelect from '$lib/components/app/ModelSelect.svelte';
	import ProviderIcon from '$lib/components/app/ProviderIcon.svelte';
	import { resolveBrand, resolveModelBrand } from '$lib/provider-brand.js';
	import type { ModelsByProvider } from '$lib/types.js';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	type Mapping = PageData['mappings'][number];
	type TargetRow = { providerId: string; modelId: string };

	let dialogOpen = $state(false);
	let editingId = $state<string | null>(null);
	let formName = $state('');
	let formTargets = $state<TargetRow[]>([]);
	let formTrustedOnly = $state(false);
	let formBusy = $state(false);

	let deleteId = $state<string | null>(null);
	let deleteBusy = $state(false);

	const providersById = $derived(new Map(data.providers.map((p) => [p.id, p])));
	const modelsByRef = $derived(
		new Map(data.models.map((m) => [`${m.providerId}/${m.modelId}`, m]))
	);

	/** A target as shown in the table: the model's display name and maker, like the pickers. */
	function describeTarget(target: TargetRow) {
		const model = modelsByRef.get(`${target.providerId}/${target.modelId}`);
		const provider = providersById.get(target.providerId);
		return {
			name: model?.displayName ?? target.modelId,
			missing: !model,
			provider: provider?.name ?? target.providerId,
			brand: resolveModelBrand(model ?? target, provider)
		};
	}

	/** "Trusted only" passes over targets whose provider may not process private data. */
	const isSkipped = (mapping: Mapping, target: TargetRow) =>
		mapping.trustedOnly && !providersById.get(target.providerId)?.allowPrivate;

	/** Only a name that names a vendor gets its logo; targets are listed in the row itself. */
	function mappingBrand(mapping: Mapping) {
		return resolveBrand(mapping.name);
	}

	const modelGroups = $derived.by<ModelsByProvider[]>(() => {
		const byProvider: Record<string, PageData['models']> = {};
		for (const model of data.models) {
			(byProvider[model.providerId] ??= []).push(model);
		}
		return data.providers
			.filter((p) => p.id in byProvider)
			.map((p) => ({ provider: p, models: byProvider[p.id]! }));
	});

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

	function openAdd() {
		editingId = null;
		formName = '';
		formTargets = [{ providerId: '', modelId: '' }];
		formTrustedOnly = false;
		dialogOpen = true;
	}

	function openEdit(mapping: Mapping) {
		editingId = mapping.id;
		formName = mapping.name;
		formTargets = mapping.targets.map((t) => ({ ...t }));
		formTrustedOnly = mapping.trustedOnly;
		dialogOpen = true;
	}

	function addTarget() {
		formTargets = [...formTargets, { providerId: '', modelId: '' }];
	}

	function removeTarget(index: number) {
		formTargets = formTargets.filter((_, i) => i !== index);
	}

	function moveTarget(index: number, delta: number) {
		const next = index + delta;
		if (next < 0 || next >= formTargets.length) return;
		const copy = [...formTargets];
		const [row] = copy.splice(index, 1);
		copy.splice(next, 0, row!);
		formTargets = copy;
	}

	function setTargetModelRef(index: number, ref: string) {
		const slash = ref.indexOf('/');
		const providerId = slash === -1 ? '' : ref.slice(0, slash);
		const modelId = slash === -1 ? '' : ref.slice(slash + 1);
		formTargets = formTargets.map((t, i) => (i === index ? { providerId, modelId } : t));
	}

	async function submitForm(event: SubmitEvent) {
		event.preventDefault();
		const name = formName.trim();
		const targets = formTargets.filter((t) => t.providerId !== '' && t.modelId !== '');
		if (targets.length === 0) {
			toast.error('Add at least one target with a provider and model');
			return;
		}
		const body = { name, targets, trustedOnly: formTrustedOnly };
		formBusy = true;
		try {
			if (editingId) {
				await api(`/api/model-mappings/${editingId}`, 'PATCH', body);
				toast.success(`Mapping "${name}" updated`);
			} else {
				await api('/api/model-mappings', 'POST', body);
				toast.success(`Mapping "${name}" created`);
			}
			dialogOpen = false;
			await invalidateAll();
		} catch (e) {
			toast.error(e instanceof Error ? e.message : 'Failed to save mapping');
		} finally {
			formBusy = false;
		}
	}

	async function setTrustedOnly(mapping: Mapping, trustedOnly: boolean) {
		try {
			await api(`/api/model-mappings/${mapping.id}`, 'PATCH', { trustedOnly });
			toast.success(
				trustedOnly
					? `"${mapping.name}" now only uses providers trusted with private data`
					: `"${mapping.name}" may use any provider again`
			);
			await invalidateAll();
		} catch (e) {
			toast.error(e instanceof Error ? e.message : 'Failed to update mapping');
		}
	}

	async function toggleEnabled(mapping: Mapping, enabled: boolean) {
		try {
			await api(`/api/model-mappings/${mapping.id}`, 'PATCH', { enabled });
			toast.success(`Mapping "${mapping.name}" ${enabled ? 'enabled' : 'disabled'}`);
			await invalidateAll();
		} catch (e) {
			toast.error(e instanceof Error ? e.message : 'Failed to update mapping');
		}
	}

	async function confirmDelete() {
		if (!deleteId) return;
		deleteBusy = true;
		try {
			await api(`/api/model-mappings/${deleteId}`, 'DELETE');
			toast.success('Mapping deleted');
			deleteId = null;
			await invalidateAll();
		} catch (e) {
			toast.error(e instanceof Error ? e.message : 'Failed to delete mapping');
		} finally {
			deleteBusy = false;
		}
	}
</script>

<svelte:head><title>Mappings · Settings · Chatty</title></svelte:head>

<SettingsHeader title="Mappings">
	{#snippet description()}
		Stable names for a list of models, tried in order until one answers. Use them in chats,
		<a
			class="underline underline-offset-4 hover:text-foreground"
			href={resolve('/settings/defaults')}>Defaults</a
		>
		and the API's <code class="rounded bg-muted px-1 py-0.5 text-xs">model</code> field.
	{/snippet}
	{#snippet actions()}
		<!-- The empty state below has its own button; one is enough. -->
		{#if data.mappings.length > 0}
			<Button onclick={openAdd} disabled={data.models.length === 0}>
				<PlusIcon class="size-4" />Add mapping
			</Button>
		{/if}
	{/snippet}
</SettingsHeader>

<SettingsSection flush>
	{#if data.mappings.length === 0}
		{#if data.models.length === 0}
			<EmptyState
				icon={RouteIcon}
				title="No mappings yet"
				description="Mappings point at models. Connect a provider and sync its models first."
			>
				<Button size="sm" href={resolve('/settings/providers')}>Go to providers</Button>
			</EmptyState>
		{:else}
			<EmptyState
				icon={RouteIcon}
				title="No mappings yet"
				description="Add a name like “fast” with a first choice and fallback models behind it."
			>
				<Button size="sm" onclick={openAdd}><PlusIcon class="size-4" />Add mapping</Button>
			</EmptyState>
		{/if}
	{:else}
		<ul class="divide-y divide-border/60" aria-label="Model mappings">
			{#each data.mappings as mapping (mapping.id)}
				{@const brand = mappingBrand(mapping)}
				{@const skippedCount = mapping.targets.filter((t) => isSkipped(mapping, t)).length}
				<SettingsListItem
					title={mapping.name}
					muted={!mapping.enabled}
					onclick={() => openEdit(mapping)}
				>
					{#snippet leading()}
						{#if brand}
							<ProviderIcon {brand} class="size-4" />
						{:else}
							<RouteIcon class="size-4" />
						{/if}
					{/snippet}
					<ol
						class="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs"
						aria-label="Targets in order"
					>
						{#each mapping.targets as target, i (i)}
							{@const t = describeTarget(target)}
							{@const skipped = isSkipped(mapping, target)}
							<li class={['flex max-w-full min-w-0 items-center gap-1.5', skipped && 'opacity-50']}>
								<span
									class="inline-flex max-w-full min-w-0 items-center gap-1.5 rounded-md border border-border/60 bg-muted/40 px-1.5 py-0.5 whitespace-nowrap"
									class:line-through={skipped}
									title={skipped
										? `${t.provider} / ${target.modelId}: skipped, this provider may not process private data`
										: `${t.provider} / ${target.modelId}`}
								>
									{#if t.brand}<ProviderIcon brand={t.brand} class="size-3 shrink-0" />{/if}
									<!-- Phones: a provider that doesn't fit goes under the model instead of clipping it. -->
									<span class="flex min-w-0 gap-x-1.5 max-sm:flex-wrap">
										<span class="truncate">{t.name}</span>
										<span class="truncate text-muted-foreground">{t.provider}</span>
									</span>
									{#if t.missing}<span class="shrink-0 text-amber-700 dark:text-amber-400"
											>unavailable</span
										>{/if}
								</span>
								<!-- Ends a line rather than starting the next one when the chips wrap. -->
								{#if i < mapping.targets.length - 1}<span
										class="text-muted-foreground"
										aria-hidden="true">→</span
									>{/if}
							</li>
						{/each}
					</ol>
					{#snippet badges()}
						{#if mapping.trustedOnly}
							<span
								class="inline-flex items-center gap-1 text-xs text-emerald-700 dark:text-emerald-400"
								title="Only routes to providers trusted with private data"
							>
								<ShieldCheckIcon class="size-3.5" aria-hidden="true" />Trusted only{skippedCount > 0
									? ` · skips ${skippedCount}`
									: ''}
							</span>
						{/if}
					{/snippet}
					{#snippet trailing()}
						<Switch
							checked={mapping.enabled}
							aria-label="Enable {mapping.name}"
							onCheckedChange={(checked) => toggleEnabled(mapping, checked)}
						/>
						<RowMenu
							label="Actions for {mapping.name}"
							items={[
								{ label: 'Edit', icon: PencilIcon, onSelect: () => openEdit(mapping) },
								mapping.trustedOnly
									? {
											label: 'Allow any provider',
											icon: ShieldOffIcon,
											onSelect: () => setTrustedOnly(mapping, false)
										}
									: {
											label: 'Trusted providers only',
											icon: ShieldCheckIcon,
											onSelect: () => setTrustedOnly(mapping, true)
										},
								'separator',
								{
									label: 'Delete',
									icon: Trash2Icon,
									destructive: true,
									onSelect: () => (deleteId = mapping.id)
								}
							]}
						/>
					{/snippet}
				</SettingsListItem>
			{/each}
		</ul>
	{/if}
</SettingsSection>

<Dialog.Root bind:open={dialogOpen}>
	<Dialog.Content class="sm:max-w-xl">
		<Dialog.Header>
			<Dialog.Title
				>{editingId
					? `Edit ${data.mappings.find((m) => m.id === editingId)?.name ?? 'mapping'}`
					: 'Add mapping'}</Dialog.Title
			>
			<Dialog.Description>Fallbacks run from top to bottom.</Dialog.Description>
		</Dialog.Header>
		<form onsubmit={submitForm} class="flex flex-col gap-4">
			<div class="flex flex-col gap-2">
				<Label for="mapping-name">Name</Label>
				<Input id="mapping-name" bind:value={formName} required placeholder="e.g. fast" />
			</div>
			<div class="flex flex-col gap-2" role="group" aria-labelledby="mapping-targets">
				<Label id="mapping-targets">Models, in order</Label>
				<ol class="flex flex-col gap-2">
					{#each formTargets as target, i (i)}
						<li class="flex items-center gap-2">
							<span class="w-4 shrink-0 text-center text-xs text-muted-foreground tabular-nums"
								>{i + 1}</span
							>
							<ModelSelect
								groups={modelGroups}
								value={target.providerId && target.modelId
									? `${target.providerId}/${target.modelId}`
									: ''}
								onselect={(v) => setTargetModelRef(i, v)}
								placeholder="Select model"
								class="w-full min-w-0 flex-1"
							/>
							<!-- A single target has nothing to reorder and can't be removed. -->
							{#if formTargets.length > 1}
								<div class="flex shrink-0 max-sm:hidden">
									<Button
										variant="ghost"
										size="icon-sm"
										onclick={() => moveTarget(i, -1)}
										disabled={i === 0}
										title="Move up"
										aria-label="Move target {i + 1} up"
									>
										<ArrowUpIcon class="size-4" />
									</Button>
									<Button
										variant="ghost"
										size="icon-sm"
										onclick={() => moveTarget(i, 1)}
										disabled={i === formTargets.length - 1}
										title="Move down"
										aria-label="Move target {i + 1} down"
									>
										<ArrowDownIcon class="size-4" />
									</Button>
									<Button
										variant="ghost"
										size="icon-sm"
										onclick={() => removeTarget(i)}
										title="Remove target"
										aria-label="Remove target {i + 1}"
									>
										<XIcon class="size-4" />
									</Button>
								</div>
								<!-- Phones: one menu, so the model name keeps its room. -->
								<div class="shrink-0 sm:hidden">
									<RowMenu
										label="Actions for target {i + 1}"
										items={[
											{
												label: 'Move up',
												icon: ArrowUpIcon,
												disabled: i === 0,
												onSelect: () => moveTarget(i, -1)
											},
											{
												label: 'Move down',
												icon: ArrowDownIcon,
												disabled: i === formTargets.length - 1,
												onSelect: () => moveTarget(i, 1)
											},
											'separator',
											{
												label: 'Remove',
												icon: XIcon,
												destructive: true,
												onSelect: () => removeTarget(i)
											}
										]}
									/>
								</div>
							{/if}
						</li>
					{/each}
				</ol>
				<Button
					variant="ghost"
					size="sm"
					class="ml-6 self-start"
					onclick={addTarget}
					disabled={formTargets.length >= 10}
				>
					<PlusIcon class="size-4" />
					Add fallback model
				</Button>
			</div>
			<div class="flex items-start justify-between gap-4 border-t border-border/60 pt-4">
				<div class="flex flex-col gap-1">
					<Label for="mapping-trusted-only">Trusted providers only</Label>
					<p id="mapping-trusted-only-hint" class="text-xs text-pretty text-muted-foreground">
						Skip models whose provider may not process private data.
					</p>
				</div>
				<Switch
					id="mapping-trusted-only"
					bind:checked={formTrustedOnly}
					aria-describedby="mapping-trusted-only-hint"
					class="mt-0.5"
				/>
			</div>
			<Dialog.Footer>
				<Dialog.Close>
					{#snippet child({ props })}
						<Button {...props} type="button" variant="outline">Cancel</Button>
					{/snippet}
				</Dialog.Close>
				<Button type="submit" disabled={formBusy}>
					{formBusy ? 'Saving…' : editingId ? 'Save changes' : 'Add mapping'}
				</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>

<Dialog.Root open={deleteId !== null} onOpenChange={(open) => !open && (deleteId = null)}>
	<Dialog.Content>
		<Dialog.Header>
			<Dialog.Title
				>Delete {data.mappings.find((m) => m.id === deleteId)?.name ?? 'mapping'}?</Dialog.Title
			>
			<Dialog.Description>
				Chats, Defaults and API clients that use this alias stop working until you pick another
				model.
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
