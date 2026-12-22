<script lang="ts">
	import { untrack } from 'svelte';
	import { toast } from 'svelte-sonner';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import RotateCcwIcon from '@lucide/svelte/icons/rotate-ccw';
	import XIcon from '@lucide/svelte/icons/x';
	import { Button } from '$lib/components/ui/button/index.js';
	import * as Tabs from '$lib/components/ui/tabs/index.js';
	import { Textarea } from '$lib/components/ui/textarea/index.js';
	import SettingsSection from '$lib/components/app/settings/SettingsSection.svelte';
	import { MAX_SUGGESTIONS } from '$lib/user-settings.js';
	import { guardUnsavedChanges } from '$lib/components/app/settings/unsaved-changes.js';

	interface SuggestionList {
		id: string;
		/** Names the tab, and the list for screen readers. */
		label: string;
		initial: string[];
		/** Shown on the home page when the list is saved empty. */
		defaults: string[];
	}

	let {
		title,
		description,
		lists,
		save
	}: {
		title: string;
		description: string;
		lists: SuggestionList[];
		/** Persists the changed lists, cleaned, by id; throws with a user-facing message on failure. */
		save: (changed: Record<string, string[]>) => Promise<void>;
	} = $props();

	const toRows = (list: string[]) => list.map((text) => ({ id: crypto.randomUUID(), text }));
	const clean = (rows: { text: string }[]) =>
		rows.map((row) => row.text.trim()).filter((text) => text.length > 0);
	const same = (a: string[], b: string[]) => a.length === b.length && a.every((t, i) => t === b[i]);

	// The editor owns its rows after the first render.
	let edits = $state(
		untrack(() =>
			Object.fromEntries(
				lists.map(({ id, initial }) => [id, { rows: toRows(initial), saved: [...initial] }])
			)
		)
	);
	let busy = $state(false);
	let active = $state(untrack(() => lists[0].id));

	const isDirty = (id: string) => !same(clean(edits[id].rows), edits[id].saved);
	const dirtyLists = $derived(lists.filter((list) => isDirty(list.id)));
	const dirty = $derived(dirtyLists.length > 0);

	guardUnsavedChanges(() => dirty);

	/** An empty list already means "show the defaults", so either counts as default. */
	function isDefault(list: SuggestionList) {
		const cleaned = clean(edits[list.id].rows);
		return cleaned.length === 0 || same(cleaned, list.defaults);
	}

	/** Stages an empty list, which follows the built-in defaults; Save commits it. */
	function resetToDefaults(id: string) {
		edits[id].rows = [];
	}

	function addRow(id: string) {
		if (edits[id].rows.length >= MAX_SUGGESTIONS) return;
		edits[id].rows.push({ id: crypto.randomUUID(), text: '' });
	}

	function removeRow(id: string, rowId: string) {
		edits[id].rows = edits[id].rows.filter((row) => row.id !== rowId);
	}

	async function onSave() {
		if (busy) return;
		const changed = Object.fromEntries(dirtyLists.map(({ id }) => [id, clean(edits[id].rows)]));
		busy = true;
		try {
			await save(changed);
			for (const [id, list] of Object.entries(changed)) {
				edits[id] = { rows: toRows(list), saved: [...list] };
			}
			toast.success(`${title} saved`);
		} catch (e) {
			toast.error(e instanceof Error ? e.message : `Failed to save ${title.toLowerCase()}`);
		} finally {
			busy = false;
		}
	}
</script>

<SettingsSection {title} {description}>
	<Tabs.Root bind:value={active} class="gap-4">
		<Tabs.List aria-label={title} class="max-sm:w-full">
			{#each lists as list (list.id)}
				<Tabs.Trigger value={list.id}>
					{list.label}
					{#if isDirty(list.id)}
						<span class="size-2 rounded-full bg-primary" aria-hidden="true"></span>
						<span class="sr-only">(unsaved changes)</span>
					{/if}
				</Tabs.Trigger>
			{/each}
		</Tabs.List>
		{#each lists as list (list.id)}
			{@const rows = edits[list.id].rows}
			<Tabs.Content value={list.id} class="flex flex-col gap-3">
				{#if rows.length > 0}
					<ul class="flex flex-col gap-2">
						{#each rows as row, i (row.id)}
							<li class="flex items-center gap-2">
								<!-- Grows to show the whole suggestion instead of clipping it; Enter doesn't add lines. -->
								<Textarea
									bind:value={row.text}
									maxlength={200}
									rows={1}
									class="min-h-9 resize-none rounded-3xl px-3 py-2 pointer-coarse:min-h-10"
									placeholder="Suggestion text"
									aria-label="{list.label} suggestion {i + 1}"
									onkeydown={(e) => {
										if (e.key === 'Enter') e.preventDefault();
									}}
								/>
								<Button
									variant="ghost"
									size="icon-sm"
									class="shrink-0"
									onclick={() => removeRow(list.id, row.id)}
									aria-label="Remove suggestion {i + 1}"
									title="Remove"
								>
									<XIcon class="size-4" />
								</Button>
							</li>
						{/each}
					</ul>
				{:else}
					<div
						class="rounded-xl border border-dashed border-border/80 px-4 py-3 text-sm text-muted-foreground"
					>
						<p>
							{isDirty(list.id)
								? 'Save to go back to the defaults:'
								: 'No custom suggestions, so the home page shows the defaults:'}
						</p>
						<p class="mt-1 text-foreground/80">{list.defaults.join(' · ')}</p>
					</div>
				{/if}
				<div class="flex flex-wrap items-center gap-1">
					<Button
						variant="ghost"
						size="sm"
						onclick={() => addRow(list.id)}
						disabled={rows.length >= MAX_SUGGESTIONS}
					>
						<PlusIcon class="size-4" />
						Add suggestion
					</Button>
					{#if !isDefault(list)}
						<Button variant="ghost" size="sm" onclick={() => resetToDefaults(list.id)}>
							<RotateCcwIcon class="size-4" />
							Reset to defaults
						</Button>
					{/if}
					<span class="ml-auto text-xs text-muted-foreground tabular-nums"
						>{rows.length} of {MAX_SUGGESTIONS}</span
					>
				</div>
			</Tabs.Content>
		{/each}
	</Tabs.Root>
	<div class="flex items-center justify-end gap-3">
		{#if dirty && !busy}
			<span class="text-xs text-muted-foreground"
				>Unsaved changes in {dirtyLists.map((list) => list.label).join(' and ')}</span
			>
		{/if}
		<Button size="sm" onclick={onSave} disabled={busy || !dirty}>
			{busy ? 'Saving…' : 'Save'}
		</Button>
	</div>
</SettingsSection>
