<script lang="ts">
	import SubagentTranscript from '$lib/components/app/SubagentTranscript.svelte';
	import type { PageData } from './$types';

	/** A coding task's subagent: its chat, read from its thread on T3. */
	let { data }: { data: PageData } = $props();

	const call = $derived(new URLSearchParams({ call: data.subagent.id }));
	const api = $derived(`/api/coding/tasks/${encodeURIComponent(data.subagent.parentId)}/subagent`);

	async function loadOutput(step: string): Promise<string> {
		const res = await fetch(`${api}/output?${call}&${new URLSearchParams({ step })}`);
		const body = (await res.json().catch(() => null)) as {
			output?: string;
			message?: string;
		} | null;
		if (res.status === 502) throw new Error("the coding machine can't be reached");
		if (!res.ok) throw new Error(body?.message ?? 'Could not load the output');
		return body?.output ?? '';
	}

	function imageSource(step: string) {
		const url = `${api}/image?${call}&${new URLSearchParams({ step })}`;
		return { url, thumbUrl: `${url}&thumb=1` };
	}
</script>

{#key data.subagent.id}
	<SubagentTranscript
		subagent={data.subagent}
		messages={data.messages}
		timeFormat={data.timeFormat}
		conversationId={data.subagent.parentId}
		source={`${api}?${call}`}
		pollMs={2500}
		{loadOutput}
		{imageSource}
	/>
{/key}
