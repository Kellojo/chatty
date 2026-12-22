<script lang="ts">
	import { page } from '$app/state';
	import ChatView from '$lib/components/app/ChatView.svelte';
	import Lazy from '$lib/components/app/Lazy.svelte';
	import { CanvasSession } from '$lib/components/canvas/canvas-session.svelte.js';
	import { pickerModelGroups, syncModelCatalog } from '$lib/state/model-catalog.svelte.js';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	const groups = $derived(pickerModelGroups(data.modelCatalog));
	$effect.pre(() => syncModelCatalog(data.modelCatalog));
	// The topbar's Chat | Canvas toggle rewrites `?view=` in place; without it, the load's default.
	const canvasView = $derived((page.url.searchParams.get('view') ?? data.view) === 'canvas');
</script>

{#key data.conversation.id}
	<!-- One canvas session per conversation; switching views keeps its selection and drawer. -->
	{@const session = new CanvasSession()}
	<ChatView
		conversation={data.conversation}
		initialMessages={data.messages}
		hasOlderMessages={data.hasOlderMessages}
		{groups}
		mappings={data.mappings}
		defaultModel={data.defaultModel}
		sttModel={data.sttModel}
		serverTts={data.serverTts}
		timeFormat={data.timeFormat}
		personas={data.personas}
		initiallyGenerating={data.generating}
		coding={data.coding ?? null}
		codingEnvironments={data.codingEnvironments}
		codingAgents={data.codingAgents}
		dispatch={data.dispatch}
		privateData={data.privateData}
		canvas={canvasView ? board : undefined}
		requestExtras={canvasView ? () => session.requestExtras() : undefined}
		canvasSession={canvasView ? session : undefined}
	/>
	{#snippet board()}
		<Lazy when load={() => import('$lib/components/canvas/Canvas.svelte')}>
			{#snippet children(Canvas)}
				<Canvas conversationId={data.conversation.id} initialBoard={data.board} {session} />
			{/snippet}
		</Lazy>
	{/snippet}
{/key}
