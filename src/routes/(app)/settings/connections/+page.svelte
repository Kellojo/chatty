<script lang="ts">
	import { goto, invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import { onMount } from 'svelte';
	import { toast } from 'svelte-sonner';
	import Loader2Icon from '@lucide/svelte/icons/loader-2';
	import PlugIcon from '@lucide/svelte/icons/plug';
	import { Badge } from '$lib/components/ui/badge/index.js';
	import { Button } from '$lib/components/ui/button/index.js';
	import SettingsHeader from '$lib/components/app/settings/SettingsHeader.svelte';
	import SettingsSection from '$lib/components/app/settings/SettingsSection.svelte';
	import SettingsListItem from '$lib/components/app/settings/SettingsListItem.svelte';
	import PaperlessIcon from '$lib/components/app/PaperlessIcon.svelte';
	import PaperlessDialog from '$lib/components/app/settings/connections/PaperlessDialog.svelte';
	import McpServerIcon from '$lib/components/app/settings/McpServerIcon.svelte';
	import { startMcpSignIn } from '$lib/components/app/settings/mcp-sign-in.js';
	import type { McpConnectionInfo } from '$lib/types.js';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	let paperlessOpen = $state(false);
	/** The server whose sign-in or sign-out is running. */
	let busyId = $state<string | null>(null);

	function host(url: string): string {
		try {
			return new URL(url).host;
		} catch {
			return url;
		}
	}

	async function connect(server: McpConnectionInfo) {
		busyId = server.id;
		try {
			// Stays busy while the browser leaves for the authorization server.
			if ((await startMcpSignIn(server)) === 'redirecting') return;
			toast.success(`Connected to ${server.name}`);
			await invalidateAll();
			busyId = null;
		} catch (e) {
			toast.error(e instanceof Error ? e.message : String(e));
			busyId = null;
		}
	}

	async function disconnect(server: McpConnectionInfo) {
		busyId = server.id;
		try {
			const res = await fetch(`/api/mcp-servers/${server.id}/oauth`, { method: 'DELETE' });
			if (!res.ok) throw new Error(`Couldn’t disconnect ${server.name}`);
			toast.success(`Disconnected ${server.name}`);
			await invalidateAll();
		} catch (e) {
			toast.error(e instanceof Error ? e.message : String(e));
		} finally {
			busyId = null;
		}
	}

	// The OAuth callback lands here with the outcome; show it once and clean the URL.
	onMount(() => {
		const params = page.url.searchParams;
		const connected = params.get('connected');
		const failed = params.get('error');
		if (!connected && !failed) return;
		if (connected) toast.success(`Connected to ${connected}`);
		else if (failed) toast.error(`Couldn’t connect: ${failed}`);
		void goto(resolve('settings/connections'), { replace: true, reset: false });
	});
</script>

<svelte:head><title>Connected apps · Settings · Chatty</title></svelte:head>

<SettingsHeader title="Connected apps">
	{#snippet description()}
		Sign in so the assistant can use these apps as you. Add more under
		<a class="underline underline-offset-4 hover:text-foreground" href={resolve('settings/mcp')}
			>MCP servers</a
		>.
	{/snippet}
</SettingsHeader>

<SettingsSection flush>
	<ul class="divide-y divide-border/60" aria-label="Connected apps">
		<SettingsListItem title="Paperless">
			{#snippet leading()}<PaperlessIcon class="size-4" />{/snippet}
			{#snippet badges()}
				{#if data.paperless}
					<Badge variant="secondary" class="text-success-foreground">Connected</Badge>
				{:else}
					<span class="sr-only">Not connected</span>
				{/if}
			{/snippet}
			{#snippet meta()}{data.paperless
					? host(data.paperless.baseUrl)
					: 'Search and read your documents'}{/snippet}
			{#snippet trailing()}
				<Button
					variant="outline"
					size="sm"
					aria-label="{data.paperless ? 'Manage' : 'Connect'} Paperless"
					onclick={() => (paperlessOpen = true)}
				>
					{data.paperless ? 'Manage' : 'Connect'}
				</Button>
			{/snippet}
		</SettingsListItem>
		{#each data.connections as server (server.id)}
			<SettingsListItem title={server.name}>
				{#snippet leading()}<McpServerIcon {server} fallback={PlugIcon} />{/snippet}
				{#snippet badges()}
					{#if server.connected}
						<Badge variant="secondary" class="text-success-foreground">Connected</Badge>
					{:else}
						<span class="sr-only">Not connected</span>
					{/if}
				{/snippet}
				{#snippet meta()}{host(server.url)}{/snippet}
				{#snippet trailing()}
					{#if server.connected}
						<Button
							variant="outline"
							size="sm"
							disabled={busyId !== null}
							aria-label="Disconnect {server.name}"
							onclick={() => disconnect(server)}
						>
							{#if busyId === server.id}<Loader2Icon class="size-4 animate-spin" />{/if}
							Disconnect
						</Button>
					{:else}
						<Button
							variant="outline"
							size="sm"
							disabled={busyId !== null}
							aria-label="Connect {server.name}"
							onclick={() => connect(server)}
						>
							{#if busyId === server.id}<Loader2Icon class="size-4 animate-spin" />{/if}
							Connect
						</Button>
					{/if}
				{/snippet}
			</SettingsListItem>
		{/each}
	</ul>
</SettingsSection>

<PaperlessDialog
	bind:open={paperlessOpen}
	account={data.paperless}
	privateData={data.privateData}
/>
