<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import CodingEffortSelect from '$lib/components/app/CodingEffortSelect.svelte';
	import CodingModelSelect from '$lib/components/app/CodingModelSelect.svelte';
	import type { CodingEnvironment } from '$lib/coding-environments.js';
	import { modelSlugLabel } from '$lib/coding-task-details.js';
	import { CodingTaskState } from '$lib/state/coding-task.svelte.js';
	import { getDefaultCodingModel } from '$lib/state/default-coding-model.svelte.js';
	import SettingsRow from './SettingsRow.svelte';
	import SettingsSection from './SettingsSection.svelte';

	/** `environments`: the enabled ones; the models offered come from the first reachable one. */
	let { environments }: { environments: CodingEnvironment[] } = $props();

	const saved = getDefaultCodingModel();
	const task = new CodingTaskState(
		untrack(() => environments),
		{ remember: false, defaultModel: saved?.current, onModelChange: saved?.set }
	);
	const choice = $derived(saved?.current ?? null);

	onMount(() => {
		const source = environments.find((e) => e.status === 'online') ?? environments[0];
		if (source) void task.selectEnvironment(source.id);
	});
</script>

<SettingsSection>
	<SettingsRow label="Default model" stack>
		{#snippet description()}
			{#if task.optionsError}
				<p class="text-destructive">{task.optionsError}</p>
			{:else if choice && task.options && !task.choiceAvailable}
				{modelSlugLabel(choice.model)} isn't available on {task.environment?.name}, which uses its
				own default instead.
			{:else if choice}
				New coding tasks start with this on every environment that offers it. Picking another model
				for a new task changes it too.
			{:else}
				New coding tasks follow each environment's own default in T3 Code until you pick a model.
			{/if}
		{/snippet}
		<div class="flex w-full flex-wrap items-center gap-2 sm:justify-end">
			<CodingModelSelect state={task} class="min-w-0 flex-1 sm:w-56 sm:flex-none" />
			<CodingEffortSelect state={task} />
			{#if choice}
				<Button variant="ghost" size="sm" onclick={() => task.resetModel()}>Reset</Button>
			{/if}
		</div>
	</SettingsRow>
</SettingsSection>
