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

	/** The server's `RenderInfo['firecrawl']` plus the credit balance. */
	type FirecrawlState = {
		source: 'env' | 'app' | null;
		hint: string | null;
		selfHosted: string | null;
	};
	type Credits = { remaining: number; plan: number | null; periodEnd: string | null };

	let {
		open = $bindable(false),
		info,
		credits
	}: {
		open?: boolean;
		info: FirecrawlState;
		credits: Credits | null;
	} = $props();

	const KEY_URL = 'https://www.firecrawl.dev/app/api-keys';

	const number = new Intl.NumberFormat();
	const date = new Intl.DateTimeFormat(undefined, {
		day: 'numeric',
		month: 'short',
		year: 'numeric',
		// Billing periods turn over at midnight UTC; local time would show the day before in the Americas.
		timeZone: 'UTC'
	});

	const source = $derived(info.source);
	/** Warns when credits are running out: none left, or under a tenth of the plan. */
	const creditLevel = $derived.by((): 'out' | 'low' | null => {
		if (!credits) return null;
		if (credits.remaining <= 0) return 'out';
		return credits.plan && credits.remaining < credits.plan / 10 ? 'low' : null;
	});

	let replacing = $state(false);
	let value = $state('');
	let saving = $state(false);
	let disconnecting = $state(false);
	let fieldError = $state<string | null>(null);
	let doneButton = $state<HTMLButtonElement | null>(null);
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
			await request('PUT', '/api/scrape/firecrawl', { apiKey: value.trim() });
			toast.success('Firecrawl connected');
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
		if (!confirm('Disconnect Firecrawl? fetch goes back to plain requests only.')) return;
		disconnecting = true;
		try {
			await request('DELETE', '/api/scrape/firecrawl');
			toast.success('Firecrawl disconnected');
			await invalidateAll();
		} catch (e) {
			toast.error(e instanceof Error ? e.message : 'Could not disconnect');
		} finally {
			disconnecting = false;
		}
	}
</script>

{#snippet missing()}<span aria-hidden="true">—</span><span class="sr-only">Not available</span
	>{/snippet}

<Dialog.Root bind:open>
	<Dialog.Content
		class="sm:max-w-lg"
		onOpenAutoFocus={(e) => {
			// Connected, there's nothing to type: start on Done rather than ringing Replace.
			if (showForm || !doneButton) return;
			e.preventDefault();
			doneButton.focus();
		}}
	>
		<Dialog.Header>
			<Dialog.Title>Firecrawl</Dialog.Title>
			<Dialog.Description>
				A real browser for pages the fetch tool can't read on its own: sites that block bots,
				JavaScript apps, and PDF or Word documents.
			</Dialog.Description>
		</Dialog.Header>

		<div class="flex flex-col gap-5">
			{#if source && !replacing}
				{#if credits}
					<!-- Coupon and pay-as-you-go credits come on top of the plan, so "left" can exceed it. -->
					<dl
						class="grid grid-cols-3 gap-3 rounded-xl border border-border/60 bg-muted/60 p-3 text-sm"
					>
						<div class="flex flex-col gap-0.5">
							<dt class="text-xs text-muted-foreground">
								{creditLevel === 'out'
									? 'Out of credits'
									: creditLevel === 'low'
										? 'Running low'
										: 'Credits left'}
							</dt>
							<dd
								class={[
									'font-medium tabular-nums',
									creditLevel === 'out' && 'text-destructive',
									creditLevel === 'low' && 'text-warning-foreground'
								]}
							>
								{number.format(credits.remaining)}
							</dd>
						</div>
						<div class="flex flex-col gap-0.5">
							<dt class="text-xs text-muted-foreground">Monthly plan</dt>
							<dd class="font-medium tabular-nums">
								{#if credits.plan}{number.format(credits.plan)}{:else}{@render missing()}{/if}
							</dd>
						</div>
						<div class="flex flex-col gap-0.5">
							<dt class="text-xs text-muted-foreground">Renews</dt>
							<dd class="font-medium whitespace-nowrap">
								{#if credits.periodEnd}{date.format(
										new Date(credits.periodEnd)
									)}{:else}{@render missing()}{/if}
							</dd>
						</div>
					</dl>
				{:else if !info.selfHosted}
					<p
						class="flex items-center gap-2 rounded-xl border border-border/60 bg-muted/60 p-3 text-sm text-muted-foreground"
					>
						<CircleAlertIcon class="size-4 shrink-0 text-warning-foreground" />Credit balance
						unavailable: Firecrawl didn't answer. Try reopening this dialog.
					</p>
				{/if}
				<div class="flex items-center justify-between gap-4 text-sm">
					<div class="flex min-w-0 flex-col gap-1">
						<span class="flex flex-wrap items-center gap-x-2 gap-y-1">
							<span class="font-medium">API key</span>
							<span class="font-mono text-muted-foreground"
								><span aria-hidden="true">••••</span><span class="sr-only"
									>ending in
								</span>{info.hint}</span
							>
							{#if source === 'env'}
								<Badge variant="outline" class="font-normal text-muted-foreground"
									>Managed by environment</Badge
								>
							{/if}
						</span>
						{#if source === 'app'}
							<span class="text-xs text-muted-foreground">Stored encrypted</span>
						{:else if source === 'env'}
							<span class="text-xs text-muted-foreground">
								Change <code class="font-mono">FIRECRAWL_API_KEY</code> and restart the server to replace
								it.
							</span>
						{/if}
					</div>
					{#if source === 'app'}
						<Button variant="outline" size="sm" onclick={() => (replacing = true)}>Replace</Button>
					{/if}
				</div>
			{/if}

			{#if info.selfHosted}
				<p class="text-sm text-muted-foreground">
					Uses the self-hosted instance at
					<span class="font-mono text-foreground">{info.selfHosted}</span>
					(<code class="font-mono">FIRECRAWL_API_URL</code>).
				</p>
			{/if}

			{#if showForm}
				<form id="firecrawl-form" onsubmit={save} class="flex flex-col gap-2">
					<div class="flex items-baseline justify-between gap-4">
						<Label for="firecrawl-value">API key</Label>
						<!-- eslint-disable svelte/no-navigation-without-resolve -- external key page -->
						<a
							class="inline-flex items-center gap-0.5 text-xs font-medium underline underline-offset-4"
							href={KEY_URL}
							target="_blank"
							rel="noreferrer">Get an API key<ExternalLinkIcon class="size-3" /></a
						>
						<!-- eslint-enable svelte/no-navigation-without-resolve -->
					</div>
					<Input
						id="firecrawl-value"
						type="password"
						bind:value
						placeholder="fc-…"
						autocomplete="off"
						required
						aria-invalid={fieldError ? 'true' : undefined}
						aria-describedby={fieldError ? 'firecrawl-error' : undefined}
						oninput={() => (fieldError = null)}
					/>
					{#if fieldError}
						<p
							id="firecrawl-error"
							role="alert"
							class="flex items-start gap-1.5 text-sm text-destructive"
						>
							<CircleAlertIcon class="mt-0.5 size-3.5 shrink-0" />{fieldError}
						</p>
					{/if}
					{#if !fieldError}
						<p class="text-xs text-muted-foreground">
							Checked with Firecrawl before it's saved, then stored encrypted.
						</p>
					{/if}
				</form>
			{/if}

			<ul class="flex flex-col gap-1 border-t border-border/60 pt-3 text-xs text-muted-foreground">
				{#if !info.selfHosted}
					<li>Each page costs 1 credit; documents 1 per page, up to 20 pages.</li>
				{/if}
				<li>Private addresses and URLs with credentials in them are never sent.</li>
			</ul>
		</div>

		<Dialog.Footer class="gap-2 sm:justify-between">
			{#if showForm}
				<div class="flex gap-2 max-sm:flex-col-reverse sm:ml-auto">
					{#if replacing}
						<Button variant="outline" onclick={() => (replacing = false)}>Cancel</Button>
					{/if}
					<Button type="submit" form="firecrawl-form" disabled={saving || !value.trim()}>
						{saving ? 'Checking key…' : replacing ? 'Save' : 'Connect'}
					</Button>
				</div>
			{:else}
				{#if source === 'app'}
					<Button
						variant="ghost"
						class="text-destructive max-sm:mt-2 sm:mr-auto"
						onclick={disconnect}
						disabled={disconnecting}>{disconnecting ? 'Disconnecting…' : 'Disconnect'}</Button
					>
				{/if}
				<Button bind:ref={doneButton} class="sm:ml-auto" onclick={() => (open = false)}>Done</Button
				>
			{/if}
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
