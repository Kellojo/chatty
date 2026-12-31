<script lang="ts">
	import { resolve } from '$app/paths';
	import AgentEditor from '$lib/components/app/AgentEditor.svelte';
	import PageHeader from '$lib/components/app/PageHeader.svelte';
	import { pickerModelGroups, syncModelCatalog } from '$lib/state/model-catalog.svelte.js';
	import { streamed } from '$lib/state/streamed.svelte.js';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	const groups = $derived(pickerModelGroups(data.modelCatalog));
	$effect.pre(() => syncModelCatalog(data.modelCatalog));
	const tools = streamed(() => data.tools);
</script>

<svelte:head><title>New agent · Chatty</title></svelte:head>

<div class="flex min-h-0 flex-1 [scrollbar-gutter:stable] flex-col overflow-y-auto">
	<div class="page-column">
		<div class="flex w-full flex-col gap-6">
			<PageHeader
				title="New agent"
				back={{ href: resolve('agents'), label: 'Agents' }}
				description="Give it a name and instructions, then choose when it runs and what it can use."
			/>
			<AgentEditor
				agent={null}
				{groups}
				mappings={data.mappings}
				tools={tools.current}
				codingEnvironments={data.codingEnvironments}
				timeFormat={data.timeFormat}
				timeZone={data.timeZone}
				privateData={data.privateData}
			/>
		</div>
	</div>
</div>
