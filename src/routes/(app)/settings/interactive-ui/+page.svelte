<script lang="ts">
	import SettingsHeader from '$lib/components/app/settings/SettingsHeader.svelte';
	import TrustedImageHostsSection from '$lib/components/app/settings/TrustedImageHostsSection.svelte';
	import Lazy from '$lib/components/app/Lazy.svelte';
</script>

<svelte:head><title>Interactive UI · Settings · Chatty</title></svelte:head>

<SettingsHeader
	title="Interactive UI"
	description="What the assistant can show in a reply, and the sites it can load images from."
/>

<TrustedImageHostsSection />

<Lazy when load={() => import('$lib/components/openui/gallery/openui-gallery.svelte')}>
	{#snippet children(OpenUIGallery)}
		<OpenUIGallery />
	{/snippet}
</Lazy>
