<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
	import ExternalLinkIcon from '@lucide/svelte/icons/external-link';
	import { Badge } from '$lib/components/ui/badge/index.js';
	import { Button } from '$lib/components/ui/button/index.js';
	import * as Dialog from '$lib/components/ui/dialog/index.js';
	import { Input } from '$lib/components/ui/input/index.js';
	import { Label } from '$lib/components/ui/label/index.js';
	import { aaRequest as request } from '../artificial-analysis.svelte.js';

	/** The server's `PresidioInfo`. */
	type PresidioState = {
		source: 'env' | 'app' | null;
		url: string | null;
		languages: string[] | null;
	};

	let {
		open = $bindable(false),
		info
	}: {
		open?: boolean;
		info: PresidioState;
	} = $props();

	const DOCS_URL = 'https://github.com/data-privacy-stack/presidio';
	const LANGUAGE_NAMES: Record<string, string> = { en: 'English', de: 'German' };

	const source = $derived(info.source);

	let replacing = $state(false);
	let value = $state('');
	let saving = $state(false);
	let fieldError = $state<string | null>(null);
	const showForm = $derived(!source || replacing);

	$effect(() => {
		if (!open) {
			replacing = false;
			value = '';
			fieldError = null;
		}
	});

	async function save(event: SubmitEvent) {
		event.preventDefault();
		saving = true;
		try {
			fieldError = null;
			await request('PUT', '/api/presidio', { url: value.trim() });
			toast.success('Presidio connected');
			replacing = false;
			value = '';
			await invalidateAll();
		} catch (e) {
			fieldError = e instanceof Error ? e.message : 'Could not save';
		} finally {
			saving = false;
		}
	}

	async function disconnect() {
		if (!confirm('Remove the Presidio URL? The private data check goes back to the model only.'))
			return;
		try {
			await request('DELETE', '/api/presidio');
			toast.success('Presidio disconnected');
			await invalidateAll();
		} catch (e) {
			toast.error(e instanceof Error ? e.message : 'Could not disconnect');
		}
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="sm:max-w-lg">
		<Dialog.Header>
			<Dialog.Title>Presidio</Dialog.Title>
			<Dialog.Description>
				Your own Presidio analyzer finds e-mail addresses, phone numbers, IBANs, card and ID numbers
				with patterns and checksums. The private data check asks it next to the Decisions model; a
				hit makes a chat or memory note private.
			</Dialog.Description>
		</Dialog.Header>

		<div class="flex flex-col gap-5">
			{#if source && !replacing}
				<div class="flex items-center justify-between gap-4 text-sm">
					<div class="flex min-w-0 flex-col gap-1">
						<span class="flex flex-wrap items-center gap-x-2 gap-y-1">
							<span class="font-medium">Analyzer URL</span>
							<span class="truncate font-mono text-muted-foreground">{info.url}</span>
							{#if source === 'env'}
								<Badge variant="outline" class="font-normal text-muted-foreground"
									>Managed by environment</Badge
								>
							{/if}
						</span>
						{#if info.languages}
							<span class="text-muted-foreground">
								Checks {info.languages.map((l) => LANGUAGE_NAMES[l] ?? l).join(' and ')} text.
								{#if !info.languages.includes('de')}For German text and ID numbers, use the image in
									<code class="font-mono">docker/presidio</code>.{/if}
							</span>
						{:else}
							<span class="flex items-center gap-1 text-destructive">
								<CircleAlertIcon class="size-3.5 shrink-0" />Not reachable right now; the check uses
								the model only until it answers.
							</span>
						{/if}
						{#if source === 'env'}
							<span class="text-muted-foreground">
								Set via the <code class="font-mono">PRESIDIO_URL</code> environment variable. Change it
								there and restart the server.
							</span>
						{/if}
					</div>
					{#if source === 'app'}
						<Button variant="outline" size="sm" onclick={() => (replacing = true)}>Replace</Button>
					{/if}
				</div>
			{/if}

			{#if showForm}
				<form id="presidio-form" onsubmit={save} class="flex flex-col gap-2">
					<Label for="presidio-value">Analyzer URL</Label>
					<Input
						id="presidio-value"
						type="url"
						bind:value
						placeholder="http://presidio:3000"
						autocomplete="off"
						required
						aria-invalid={fieldError ? 'true' : undefined}
						aria-describedby={fieldError ? 'presidio-error' : undefined}
						oninput={() => (fieldError = null)}
					/>
					{#if fieldError}
						<p
							id="presidio-error"
							role="alert"
							class="flex items-start gap-1.5 text-sm text-destructive"
						>
							<CircleAlertIcon class="mt-0.5 size-3.5 shrink-0" />{fieldError}
						</p>
					{/if}
					<p class="text-xs text-muted-foreground">
						The text being checked is sent to this URL, so use your own instance, e.g. the
						<code class="font-mono">presidio</code> service of the compose file. It can be on your private
						network.
					</p>
					<p class="text-xs text-muted-foreground">
						<!-- eslint-disable svelte/no-navigation-without-resolve -- external docs -->
						<a
							class="inline-flex items-center gap-0.5 font-medium text-foreground underline underline-offset-4"
							href={DOCS_URL}
							target="_blank"
							rel="noreferrer">About Presidio<ExternalLinkIcon class="size-3" /></a
						>
						<!-- eslint-enable svelte/no-navigation-without-resolve -->
						· A test analysis runs before the URL is saved.
					</p>
				</form>
			{/if}
		</div>

		<Dialog.Footer class="gap-2 sm:justify-between">
			{#if showForm}
				<div class="flex gap-2 max-sm:flex-col-reverse sm:ml-auto">
					{#if replacing}
						<Button variant="outline" onclick={() => (replacing = false)}>Cancel</Button>
					{/if}
					<Button type="submit" form="presidio-form" disabled={saving || !value.trim()}>
						{saving ? 'Testing…' : replacing ? 'Save' : 'Connect'}
					</Button>
				</div>
			{:else}
				{#if source === 'app'}
					<Button variant="ghost" class="text-destructive sm:mr-auto" onclick={disconnect}
						>Disconnect</Button
					>
				{/if}
				<Button class="sm:ml-auto" onclick={() => (open = false)}>Done</Button>
			{/if}
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
