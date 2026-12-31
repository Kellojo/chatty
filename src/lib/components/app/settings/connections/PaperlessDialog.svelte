<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
	import { Button } from '$lib/components/ui/button/index.js';
	import * as Dialog from '$lib/components/ui/dialog/index.js';
	import { Input } from '$lib/components/ui/input/index.js';
	import { Label } from '$lib/components/ui/label/index.js';
	import { Switch } from '$lib/components/ui/switch/index.js';
	import type { PrivateDataStatus } from '$lib/types.js';
	import { aaRequest as request } from '../artificial-analysis.svelte.js';

	let {
		open = $bindable(false),
		account,
		privateData
	}: {
		open?: boolean;
		account: { baseUrl: string; private: boolean } | null;
		privateData: Pick<PrivateDataStatus, 'enabled' | 'available'>;
	} = $props();

	let replacing = $state(false);
	let url = $state('');
	let token = $state('');
	let isPrivate = $state(false);
	let busy = $state(false);
	let formError = $state<string | null>(null);

	const showForm = $derived(!account || replacing);
	/** Shown while private data is on, or to turn off a connection that is still private. */
	const showPrivate = $derived(privateData.enabled || (account?.private ?? false));

	/** Documents start private where a trusted model can use them. */
	const savedPrivate = () => account?.private ?? (privateData.enabled && privateData.available);

	// Reset each time the dialog opens.
	let wasOpen = false;
	$effect(() => {
		if (open && !wasOpen) {
			replacing = false;
			url = account?.baseUrl ?? '';
			token = '';
			formError = null;
			isPrivate = savedPrivate();
		}
		wasOpen = open;
	});

	const message = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);

	function cancelReplace() {
		replacing = false;
		formError = null;
		isPrivate = savedPrivate();
	}

	async function connect(event: SubmitEvent) {
		event.preventDefault();
		busy = true;
		formError = null;
		try {
			await request('PUT', '/api/paperless', { url, token, private: isPrivate });
			toast.success('Paperless connected');
			token = '';
			replacing = false;
			await invalidateAll();
		} catch (e) {
			formError = message(e, 'Could not connect');
		} finally {
			busy = false;
		}
	}

	async function setPrivate(value: boolean) {
		isPrivate = value;
		// In the form it is saved with the rest.
		if (showForm) return;
		busy = true;
		try {
			await request('PATCH', '/api/paperless', { private: value });
			await invalidateAll();
		} catch (e) {
			isPrivate = !value;
			toast.error(message(e, 'Could not save'));
		} finally {
			busy = false;
		}
	}

	async function disconnect() {
		if (!confirm('Disconnect Paperless? Chatty deletes the stored token.')) return;
		busy = true;
		try {
			await request('DELETE', '/api/paperless');
			toast.success('Paperless disconnected');
			open = false;
			await invalidateAll();
		} catch (e) {
			toast.error(message(e, 'Could not disconnect'));
		} finally {
			busy = false;
		}
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="sm:max-w-lg">
		<Dialog.Header>
			<Dialog.Title>Paperless</Dialog.Title>
			<Dialog.Description>
				The assistant can search and read your documents. It can’t change or delete them.
			</Dialog.Description>
		</Dialog.Header>

		<div class="flex flex-col gap-5">
			{#if showForm}
				<form id="paperless-form" onsubmit={connect} class="flex flex-col gap-4">
					<div class="flex flex-col gap-2">
						<Label for="paperless-url">Address</Label>
						<Input
							id="paperless-url"
							type="url"
							bind:value={url}
							placeholder="https://paperless.example.com"
							required
							oninput={() => (formError = null)}
						/>
						<p class="text-xs text-muted-foreground">
							The one you open in your browser, so links to documents work.
						</p>
					</div>
					<div class="flex flex-col gap-2">
						<Label for="paperless-token">API token</Label>
						<Input
							id="paperless-token"
							type="password"
							bind:value={token}
							placeholder="Paste the token"
							autocomplete="off"
							required
							oninput={() => (formError = null)}
						/>
						<p class="text-xs text-pretty text-muted-foreground">
							In Paperless, create a user that can only view documents, sign in as that user and
							copy the token from My Profile. Chatty stores it encrypted.
						</p>
					</div>
					{#if formError}
						<p role="alert" class="flex items-start gap-1.5 text-sm text-destructive">
							<CircleAlertIcon class="mt-0.5 size-3.5 shrink-0" />{formError}
						</p>
					{/if}
				</form>
			{:else if account}
				<div class="flex items-center justify-between gap-4 text-sm">
					<div class="flex min-w-0 flex-col gap-1">
						<span class="font-medium break-all">{account.baseUrl}</span>
						<span class="text-muted-foreground">Token stored encrypted</span>
					</div>
					<Button variant="outline" size="sm" disabled={busy} onclick={() => (replacing = true)}
						>Replace</Button
					>
				</div>
			{/if}

			{#if showPrivate}
				<div class="flex items-start justify-between gap-4 border-t border-border/60 pt-4">
					<div class="flex flex-col gap-1">
						<Label for="paperless-private">Treat documents as private data</Label>
						<p class="text-xs text-pretty text-muted-foreground">
							Only models trusted with private data can use them, and a chat that does becomes
							private.
						</p>
					</div>
					<Switch
						id="paperless-private"
						checked={isPrivate}
						onCheckedChange={setPrivate}
						disabled={busy}
						class="mt-0.5"
					/>
				</div>
			{/if}
		</div>

		<Dialog.Footer class="gap-2 sm:justify-between">
			{#if showForm}
				<div class="flex gap-2 max-sm:flex-col-reverse sm:ml-auto">
					{#if replacing}
						<Button variant="outline" onclick={cancelReplace}>Cancel</Button>
					{/if}
					<Button
						type="submit"
						form="paperless-form"
						disabled={busy || !url.trim() || !token.trim()}
					>
						{busy ? 'Checking…' : replacing ? 'Save' : 'Connect'}
					</Button>
				</div>
			{:else}
				<Button
					variant="ghost"
					class="text-destructive sm:mr-auto"
					disabled={busy}
					onclick={disconnect}>Disconnect</Button
				>
				<Button class="sm:ml-auto" onclick={() => (open = false)}>Done</Button>
			{/if}
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
