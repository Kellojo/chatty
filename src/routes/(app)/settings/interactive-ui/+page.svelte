<script lang="ts">
	import SettingsHeader from '$lib/components/app/settings/SettingsHeader.svelte';
	import TrustedImageHostsSection from '$lib/components/app/settings/TrustedImageHostsSection.svelte';
	import OpenUIGallery from '$lib/components/openui/gallery/openui-gallery.svelte';
</script>

<svelte:head><title>Interactive UI · Settings · Chatty</title></svelte:head>

<SettingsHeader title="Interactive UI">
	{#snippet description()}
		Everything the assistant can put in a reply, rendered live from sample programs. Ask for any of
		it by name in a chat (“show it as a Kanban”, “make me a quiz”). Buttons here don’t send
		anything.
	{/snippet}
</SettingsHeader>

<TrustedImageHostsSection />

<OpenUIGallery />
