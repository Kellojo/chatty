<script lang="ts">
	import LockIcon from '@lucide/svelte/icons/lock';
	import AgentEditor from '$lib/components/app/AgentEditor.svelte';
	import AgentHeader from '$lib/components/app/AgentHeader.svelte';
	import { pickerModelGroups, syncModelCatalog } from '$lib/state/model-catalog.svelte.js';
	import { streamed } from '$lib/state/streamed.svelte.js';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	const builtin = $derived(data.agent.userId === null);
	const groups = $derived(pickerModelGroups(data.modelCatalog));
	$effect.pre(() => syncModelCatalog(data.modelCatalog));
	const tools = streamed(() => data.tools);
	// Bumped to discard edits: remounts the editor from the saved agent.
	let resets = $state(0);
</script>

<svelte:head><title>{data.agent.name} · Agents · Chatty</title></svelte:head>

<div class="flex min-h-0 flex-1 [scrollbar-gutter:stable] flex-col overflow-y-auto">
	<div class="page-column">
		<div class="flex w-full flex-col gap-6">
			<AgentHeader agent={data.agent} active="setup" timeFormat={data.timeFormat} />
			{#if builtin}
				<!-- The header's Built-in badge names it; this says what that means here. -->
				<p
					class="flex items-start gap-2.5 rounded-xl border border-border/70 bg-muted/40 px-4 py-3 text-sm text-pretty text-muted-foreground"
				>
					<LockIcon class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
					It ships with Chatty, so its setup is read-only. You can still switch it on or off and run it.
				</p>
			{/if}
			<!-- Keyed so switching between agents starts the form over. -->
			{#key `${data.agent.id}:${resets}`}
				<AgentEditor
					agent={data.agent}
					{groups}
					mappings={data.mappings}
					tools={tools.current}
					codingEnvironments={data.codingEnvironments}
					timeFormat={data.timeFormat}
					timeZone={data.timeZone}
					privateData={data.privateData}
					readonly={builtin}
					onreset={() => resets++}
				/>
			{/key}
		</div>
	</div>
</div>
