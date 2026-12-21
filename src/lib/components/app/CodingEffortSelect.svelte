<script lang="ts">
	import * as Select from '$lib/components/ui/select/index.js';
	import { effectiveDefaultModel } from '$lib/coding-environments.js';
	import { getDefaultCodingModel } from '$lib/state/default-coding-model.svelte.js';
	import type { CodingTaskState } from '$lib/state/coding-task.svelte.js';

	/** Reasoning effort of the picked coding model; nothing for models without levels. */
	let {
		state: task,
		disabled = false,
		class: triggerClass
	}: {
		state: CodingTaskState;
		disabled?: boolean;
		class?: string;
	} = $props();

	const effort = $derived(task.selectedModel?.effort ?? null);
	const saved = getDefaultCodingModel();
	/** Of the user's default model: the level new tasks start with; of others, the model's own. */
	const defaultLevel = $derived.by(() => {
		const start = effectiveDefaultModel(
			task.options?.models ?? [],
			saved?.current ?? null,
			task.defaultModel
		);
		return start?.model === task.selectedModel ? start?.effort : effort?.default;
	});
	const label = $derived(
		effort?.levels.find((l) => l.value === task.effortValue)?.label ?? 'Default effort'
	);
</script>

{#if effort}
	<Select.Root type="single" value={task.effortValue} onValueChange={(v) => task.setEffort(v)}>
		<Select.Trigger
			class={triggerClass}
			{disabled}
			aria-label="Reasoning effort: {label}"
			title="Reasoning effort: {label}"
		>
			<span class="truncate">{label}</span>
		</Select.Trigger>
		<Select.Content>
			<Select.Group>
				<Select.Label>Reasoning effort</Select.Label>
				{#each effort.levels as level (level.value)}
					<Select.Item value={level.value} label={level.label}>
						{level.label}
						{#if level.value === defaultLevel}
							<span
								class="rounded border border-border px-1 text-[11px] font-medium text-muted-foreground"
								title="Used unless you pick another level"
							>
								Default
							</span>
						{/if}
					</Select.Item>
				{/each}
			</Select.Group>
		</Select.Content>
	</Select.Root>
{/if}
