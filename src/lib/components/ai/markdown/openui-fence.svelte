<script lang="ts">
	import Code from 'streamdown-svelte/code';
	import OpenUIRenderer from '$lib/components/openui/openui-renderer.svelte';
	import { getChatViewContext } from '$lib/components/app/chat-view-context.js';

	/** A ```openui fence: generative UI the model wrote in OpenUI Lang. */
	let {
		code,
		isIncomplete,
		language,
		meta
	}: { code: string; isIncomplete: boolean; language: string; meta?: string } = $props();

	// Undefined outside a chat view (agent transcripts, previews): buttons there send nothing.
	const chatView = getChatViewContext();

	const id = $props.id();
	// The token Streamdown would have handed its own code block for this fence.
	const token = $derived({
		type: 'code' as const,
		raw: `\`\`\`${language}\n${code}\n\`\`\``,
		lang: meta ? `${language} ${meta}` : language,
		text: code
	});
</script>

<OpenUIRenderer
	source={code}
	streaming={isIncomplete}
	onAssistantMessage={(text) => chatView?.().sendMessage?.(text)}
>
	<!-- Not OpenUI after all (prose, or another language): show it like any other fence. -->
	{#snippet fallback()}
		<Code {token} {id} {isIncomplete} />
	{/snippet}
</OpenUIRenderer>
