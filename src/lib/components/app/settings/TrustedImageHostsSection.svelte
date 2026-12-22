<script lang="ts">
	import { toast } from 'svelte-sonner';
	import XIcon from '@lucide/svelte/icons/x';
	import { Button } from '$lib/components/ui/button/index.js';
	import SettingsSection from './SettingsSection.svelte';
	import { getTrustedImageHosts } from '$lib/state/trusted-image-hosts.svelte.js';

	const trusted = getTrustedImageHosts();

	async function remove(host: string) {
		if (!(await trusted?.set(host, false))) toast.error(`Couldn’t remove ${host}`);
	}
</script>

{#if trusted}
	<SettingsSection
		title="Trusted image sites"
		description="Images from these sites load without asking, through Chatty’s image proxy."
	>
		{#if trusted.hosts.length === 0}
			<p
				class="rounded-xl border border-dashed border-border/80 px-4 py-3 text-sm text-muted-foreground"
			>
				None yet. To add one, choose “Always load from this site” on an image in a reply.
			</p>
		{:else}
			<ul class="flex flex-col divide-y divide-border/60">
				{#each trusted.hosts as host (host)}
					<li class="flex min-w-0 items-center justify-between gap-3 py-1.5">
						<span class="truncate text-sm" title={host}>{host}</span>
						<Button
							variant="ghost"
							size="icon"
							class="size-8 shrink-0"
							aria-label="Stop loading images from {host}"
							onclick={() => remove(host)}><XIcon class="size-4" /></Button
						>
					</li>
				{/each}
			</ul>
		{/if}
	</SettingsSection>
{/if}
