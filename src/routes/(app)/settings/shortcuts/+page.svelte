<script lang="ts">
	import SettingsHeader from '$lib/components/app/settings/SettingsHeader.svelte';
	import SettingsSection from '$lib/components/app/settings/SettingsSection.svelte';
	import ShortcutKeys from '$lib/components/app/ShortcutKeys.svelte';
	import { COMBOS, SHORTCUT_GROUPS } from '$lib/state/shortcuts.js';

	// Two stacks of about the same height, split as in ShortcutsDialog.
	const columns = [SHORTCUT_GROUPS.slice(0, 2), SHORTCUT_GROUPS.slice(2)];
</script>

<svelte:head><title>Keyboard shortcuts · Settings · Chatty</title></svelte:head>

<SettingsHeader title="Keyboard shortcuts">
	{#snippet description()}
		Work without the mouse. For anything not listed, press <ShortcutKeys
			entry={{ combos: [COMBOS['command-palette']] }}
		/> and start typing.
	{/snippet}
</SettingsHeader>

<div class="@container">
	<div class="grid gap-6 @2xl:grid-cols-2">
		{#each columns as column, i (i)}
			<div class="flex min-w-0 flex-col gap-6">
				{#each column as group (group.title)}
					<SettingsSection title={group.title} description={group.description}>
						<dl class="flex flex-col">
							{#each group.entries as entry (entry.label)}
								<div
									class="grid grid-cols-[1fr_auto] items-start gap-x-4 gap-y-1 border-t border-border/60 py-2.5 first:border-t-0 first:pt-0 last:pb-0"
								>
									<dt class="min-w-0 text-sm font-medium text-pretty">{entry.label}</dt>
									<dd><ShortcutKeys {entry} /></dd>
									{#if entry.description}
										<dd class="col-span-2 text-sm text-muted-foreground">
											{entry.description}
										</dd>
									{/if}
								</div>
							{/each}
						</dl>
					</SettingsSection>
				{/each}
			</div>
		{/each}
	</div>
</div>
