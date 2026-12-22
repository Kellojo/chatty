<script lang="ts">
	import * as DropdownMenu from '$lib/components/ui/dropdown-menu/index.js';
	import type { CodingConversation, CodingModelOption } from '$lib/coding-environments.js';
	import {
		autonomyFromRuntimeMode,
		modelSlugLabel,
		runtimeModeLabel
	} from '$lib/coding-task-details.js';
	import { loadCodingModels } from '$lib/state/coding-models.js';
	import SlidersHorizontalIcon from '@lucide/svelte/icons/sliders-horizontal';
	import { FULL_ACCESS_TONE } from './coding-icons.js';

	/** The task menu's "Model and permissions…", with the current choice under it. */
	let {
		coding,
		onselect
	}: {
		coding: CodingConversation;
		/** Opens the settings dialog; without it (no environment left) the row only informs. */
		onselect?: () => void;
	} = $props();

	// The task stores only the model's slug; its display name comes from the environment.
	let modelOption = $state<CodingModelOption | null>(null);
	$effect(() => {
		const { environmentId, providerInstanceId, model } = coding;
		modelOption = null;
		if (!environmentId) return;
		let stale = false;
		loadCodingModels(environmentId)
			.then((models) => {
				if (stale) return;
				modelOption =
					models.find((m) => m.providerInstanceId === providerInstanceId && m.model === model) ??
					null;
			})
			.catch(() => {}); // Keeps the name derived from the slug.
		return () => {
			stale = true;
		};
	});

	const effort = $derived(
		modelOption?.effort?.levels.find((l) => l.value === coding.effort?.value)?.label ??
			coding.effort?.value
	);
	const fullAccess = $derived(autonomyFromRuntimeMode(coding.runtimeMode) === 'full-access');
</script>

<DropdownMenu.Item
	disabled={!onselect}
	class="items-start"
	title={modelOption ? `${modelOption.providerLabel}, ${coding.model}` : coding.model}
	onSelect={onselect}
>
	<SlidersHorizontalIcon class="mt-0.5 size-4" />
	<span class="flex min-w-0 flex-col">
		<span>Model and permissions…</span>
		<span class="truncate text-xs font-normal text-muted-foreground">
			{modelOption?.label ?? modelSlugLabel(coding.model)}{effort ? `, ${effort}` : ''},
			<span class={fullAccess ? FULL_ACCESS_TONE : ''}>{runtimeModeLabel(coding.runtimeMode)}</span>
		</span>
	</span>
</DropdownMenu.Item>
