<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { toast } from 'svelte-sonner';
	import ShieldAlertIcon from '@lucide/svelte/icons/shield-alert';
	import { Switch } from '$lib/components/ui/switch/index.js';
	import { Input } from '$lib/components/ui/input/index.js';
	import SettingsHeader from '$lib/components/app/settings/SettingsHeader.svelte';
	import SettingsSection from '$lib/components/app/settings/SettingsSection.svelte';
	import SettingsRow from '$lib/components/app/settings/SettingsRow.svelte';
	import PrivateDataDiagram from '$lib/components/app/settings/PrivateDataDiagram.svelte';
	import PrivacyCheckTest from '$lib/components/app/settings/PrivacyCheckTest.svelte';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	// Shown while a change is saving, until the refreshed data agrees.
	let pending = $state<boolean | null>(null);
	const enabled = $derived(pending ?? data.privateDataEnabled);

	async function setPrivateData(value: boolean) {
		pending = value;
		try {
			const res = await fetch('/api/settings/private-data', {
				method: 'PUT',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ privateDataEnabled: value })
			});
			if (!res.ok) {
				const payload = (await res.json().catch(() => null)) as { message?: string } | null;
				throw new Error(payload?.message ?? `Request failed (${res.status})`);
			}
			toast.success(value ? 'Private data is on' : 'Private data controls are hidden');
			// The app shell's privateData status shows or hides every private control.
			await invalidateAll().catch(() => undefined);
		} catch (e) {
			toast.error(e instanceof Error ? e.message : "Couldn't change the setting. Try again.");
		}
		if (pending === value) pending = null;
	}

	// The user's own default for new chats (saved with their other settings).
	let defaultPending = $state<boolean | null>(null);
	const privateByDefault = $derived(defaultPending ?? data.privateByDefault);

	async function setPrivateByDefault(value: boolean) {
		defaultPending = value;
		try {
			const res = await fetch('/api/user/settings', {
				method: 'PUT',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ privateByDefault: value })
			});
			if (!res.ok) throw new Error(`Request failed (${res.status})`);
			await invalidateAll().catch(() => undefined);
		} catch {
			toast.error("Couldn't change the setting. Try again.");
		}
		if (defaultPending === value) defaultPending = null;
	}

	const hasTrusted = $derived(data.trustedProviders.length > 0);

	// The automatic check of public chats (admin settings).
	const detection = $derived(data.chatDetection);
	let detectPending = $state<boolean | null>(null);
	const detectChats = $derived(detectPending ?? detection.enabled);
	/** The check runs for everyone's public chats: switched on, and a trusted Decisions model is set. */
	const detecting = $derived(detectChats && detection.available);

	async function saveDetection(body: Record<string, unknown>): Promise<boolean> {
		try {
			const res = await fetch('/api/settings/private-data', {
				method: 'PUT',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify(body)
			});
			if (!res.ok) {
				const payload = (await res.json().catch(() => null)) as { message?: string } | null;
				throw new Error(payload?.message ?? `Request failed (${res.status})`);
			}
			await invalidateAll().catch(() => undefined);
			return true;
		} catch (e) {
			toast.error(e instanceof Error ? e.message : "Couldn't change the setting. Try again.");
			return false;
		}
	}

	async function setDetectChats(value: boolean) {
		detectPending = value;
		await saveDetection({ detectChats: value });
		if (detectPending === value) detectPending = null;
	}

	/** Seconds in the field; saved on change, clamped to the server's limits. */
	let timeoutSeconds = $derived(Math.round(detection.timeoutMs / 1000));
	async function saveTimeout() {
		const { min, max } = detection.timeoutLimits;
		const ms = Math.min(max, Math.max(min, Math.round(Number(timeoutSeconds) * 1000)));
		if (!Number.isFinite(ms) || ms === detection.timeoutMs) return;
		if (await saveDetection({ chatCheckTimeoutMs: ms })) toast.success('Saved');
	}

	const pausedUntil = $derived(
		detection.pausedUntil
			? new Date(detection.pausedUntil).toLocaleTimeString([], {
					hour: '2-digit',
					minute: '2-digit'
				})
			: null
	);
	const pausedNote = $derived(
		pausedUntil
			? `Paused until ${pausedUntil}: the Decisions model ${detection.lastFailure === 'timeout' ? 'timed out' : 'failed'} ${detection.failures} times in a row. Messages are sent unchecked meanwhile.`
			: ''
	);
</script>

<svelte:head><title>Private data · Settings · Chatty</title></svelte:head>

<SettingsHeader
	title="Private data"
	description="Private chats, memory notes, documents and agents only reach models on providers trusted with private data."
/>

{#if data.isAdmin}
	<SettingsSection title="For everyone on this Chatty">
		<SettingsRow
			label="Allow private data"
			for="general-private-data"
			description="Shows the lock in chats and the Private switch for memory notes and agents. Turning it off only hides these: what is already private stays private."
		>
			<Switch id="general-private-data" checked={enabled} onCheckedChange={setPrivateData} />
		</SettingsRow>
		<div class="flex flex-col gap-2.5 pb-1 text-sm">
			{#if data.trustedProviders.length === 0}
				<p
					class="flex items-start gap-2 rounded-xl bg-amber-500/10 px-3 py-2 text-amber-800 dark:text-amber-300"
					role="note"
				>
					<ShieldAlertIcon class="mt-px size-4 shrink-0" aria-hidden="true" />
					<span>
						No provider may process private data yet, so nothing can be made private. Turn on
						<strong class="font-medium">Can process private data</strong> for a provider in
						<a
							class="font-medium underline decoration-current/40 underline-offset-2 hover:decoration-current"
							href={resolve('/settings/providers')}>Providers</a
						>.
					</span>
				</p>
			{:else}
				<p class="text-muted-foreground">
					Change which providers are trusted in
					<a
						class="font-medium text-foreground underline decoration-current/40 underline-offset-2 hover:decoration-current"
						href={resolve('/settings/providers')}>Providers</a
					>.
				</p>
			{/if}
		</div>
		{#if enabled}
			<SettingsRow
				label="Detect private data in chats"
				for="general-detect-chats"
				description="Checks each message and reply in a public chat, and makes the chat private when it looks like health, money, contact details, a birth date or secrets."
			>
				<Switch
					id="general-detect-chats"
					checked={detectChats}
					disabled={!detection.available}
					onCheckedChange={setDetectChats}
				/>
			</SettingsRow>
			{#if !detection.available}
				<p class="pb-1 text-sm text-muted-foreground" role="note">
					Needs a Decisions model on a provider trusted with private data. Pick one in
					<a
						class="font-medium text-foreground underline decoration-current/40 underline-offset-2 hover:decoration-current"
						href={resolve('/settings/defaults')}>Defaults</a
					>.
				</p>
			{:else if detectChats}
				<ul
					class="flex flex-col gap-1.5 rounded-xl border border-border/60 bg-muted/40 px-3 py-2.5 text-sm text-muted-foreground"
					aria-label="How the check works"
				>
					{#if detection.model}
						<li>
							Runs on <span class="font-medium text-foreground">{detection.model}</span>, which may
							process private data, so nothing leaves trusted providers to be checked.
						</li>
					{/if}
					<li>
						On a trusted model the chat goes on privately. On any other model the message is held
						back until someone picks a trusted model and regenerates.
					</li>
					<li>
						The chat shows a lock note where it became private. Making it public again stops the
						check for that chat.
					</li>
					<li>
						Images, audio, PDFs and tool results aren't checked. A check that takes too long or
						fails lets the message through unchecked.
					</li>
				</ul>
				<SettingsRow
					label="Time limit per check"
					for="general-chat-check-timeout"
					stack
					description={`A message waits this long for its check before it is sent unchecked. Raise it if your Decisions model is slow to load.${detection.medianLatencyMs !== null ? ` Checks take about ${(detection.medianLatencyMs / 1000).toFixed(1)} s here.` : ''}`}
				>
					<div class="flex items-center gap-2">
						<Input
							id="general-chat-check-timeout"
							type="number"
							class="w-20"
							min={detection.timeoutLimits.min / 1000}
							max={detection.timeoutLimits.max / 1000}
							step={1}
							bind:value={timeoutSeconds}
							onchange={saveTimeout}
						/>
						<span class="text-sm text-muted-foreground">seconds</span>
					</div>
				</SettingsRow>
				{#if pausedUntil}
					<p
						class="flex items-start gap-2 rounded-xl bg-amber-500/10 px-3 py-2 text-sm text-amber-800 dark:text-amber-300"
						role="status"
					>
						<ShieldAlertIcon class="mt-px size-4 shrink-0" aria-hidden="true" />
						<span>{pausedNote}</span>
					</p>
				{/if}
			{/if}
			{#if detection.available}
				<PrivacyCheckTest model={detection.model} />
			{/if}
		{/if}
	</SettingsSection>
{/if}

{#if enabled}
	<SettingsSection title="Your chats">
		<SettingsRow
			label="New chats are private"
			for="pref-private-by-default"
			description={hasTrusted
				? 'New chats start with the lock on. You can still turn it off per chat.'
				: 'Takes effect once a provider is trusted with private data.'}
		>
			<Switch
				id="pref-private-by-default"
				checked={privateByDefault}
				onCheckedChange={setPrivateByDefault}
			/>
		</SettingsRow>
		{#if detecting}
			<div
				class="flex flex-col gap-1 border-t border-border/60 pt-4 text-sm"
				data-testid="chat-detection-note"
			>
				<p class="font-medium">Public chats are checked for private data</p>
				<p class="text-muted-foreground">
					When a message or reply looks like health, money, contact details, a birth date or
					secrets, the chat becomes private and says so where it happened.
					{#if detection.markedChats > 0}
						{detection.markedChats === 1
							? '1 of your chats was'
							: `${detection.markedChats} of your chats were`} made private this way.
					{/if}
					To undo it for a chat, choose
					<span class="font-medium text-foreground">Make public…</span> in its menu; Chatty then leaves
					that chat alone.
				</p>
			</div>
		{:else if detection.markedChats > 0}
			<p class="text-sm text-muted-foreground">
				{detection.markedChats === 1 ? '1 chat was' : `${detection.markedChats} chats were`} made private
				automatically because a message looked like private data.
			</p>
		{/if}
	</SettingsSection>

	<SettingsSection title="How it works">
		<PrivateDataDiagram
			trustedProviders={data.trustedProviders}
			chatDetection={detecting}
			class="mb-1"
		/>
	</SettingsSection>
{/if}
