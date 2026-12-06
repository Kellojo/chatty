<script lang="ts">
	import { resolve } from '$app/paths';
	import SettingsHeader from '$lib/components/app/settings/SettingsHeader.svelte';
	import OpenUIGallery from '$lib/components/openui/gallery/openui-gallery.svelte';
</script>

<svelte:head><title>Interactive UI · Settings · Chatty</title></svelte:head>

<SettingsHeader title="Interactive UI">
	{#snippet description()}
		Every component, function and widget the assistant can put in a reply, rendered live from sample
		programs. Buttons here don’t send anything. Which of them the assistant is taught is set under <a
			href={resolve('/settings/conversation')}
			class="text-foreground underline underline-offset-2 hover:no-underline">Conversation</a
		>.
	{/snippet}
</SettingsHeader>

<OpenUIGallery />
