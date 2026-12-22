<script lang="ts">
	import SubagentTranscript from '$lib/components/app/SubagentTranscript.svelte';
	import type { PageData } from './$types';

	/** One of Chatty's own subagents (`run_subagent`): its chat, and stopping it. */
	let { data }: { data: PageData } = $props();

	const api = $derived(`/api/subagents/${encodeURIComponent(data.subagent.id)}`);
</script>

{#key data.subagent.id}
	<SubagentTranscript
		subagent={data.subagent}
		messages={data.messages}
		timeFormat={data.timeFormat}
		conversationId={data.subagent.id}
		source={api}
		stopUrl={`${api}/stop`}
	/>
{/key}
