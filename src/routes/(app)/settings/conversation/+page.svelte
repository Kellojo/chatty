<script lang="ts">
	import { toast } from 'svelte-sonner';
	import { resolve } from '$app/paths';
	import { guardUnsavedChanges } from '$lib/components/app/settings/unsaved-changes.js';
	import { Button } from '$lib/components/ui/button/index.js';
	import SettingsHeader from '$lib/components/app/settings/SettingsHeader.svelte';
	import SettingsSection from '$lib/components/app/settings/SettingsSection.svelte';
	import SuggestionsEditor from '$lib/components/app/SuggestionsEditor.svelte';
	import * as Select from '$lib/components/ui/select/index.js';
	import {
		DEFAULT_CODING_SUGGESTIONS,
		DEFAULT_SUGGESTIONS,
		MAX_GLOBAL_INSTRUCTIONS_LENGTH,
		OPENUI_TIERS,
		type OpenUITier
	} from '$lib/user-settings.js';
	import { Textarea } from '$lib/components/ui/textarea/index.js';
	import { onMount, untrack } from 'svelte';
	import SettingsRow from '$lib/components/app/settings/SettingsRow.svelte';
	import AnimatedNumber from '$lib/components/app/AnimatedNumber.svelte';
	import SpeechPreviewButton from '$lib/components/app/settings/SpeechPreviewButton.svelte';
	import { createSpeechPlayback } from '$lib/state/speech-playback.svelte.js';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	let instructions = $state(data.settings.globalInstructions);
	let savedInstructions = $state(data.settings.globalInstructions);
	let instructionsBusy = $state(false);

	async function putSettings(body: {
		suggestions?: string[];
		codingSuggestions?: string[];
		globalInstructions?: string;
		speechVolume?: number;
		openuiTier?: OpenUITier;
	}) {
		const res = await fetch('/api/user/settings', {
			method: 'PUT',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify(body)
		});
		if (!res.ok) {
			const payload = (await res.json().catch(() => null)) as { message?: string } | null;
			throw new Error(payload?.message ?? `Request failed (${res.status})`);
		}
	}

	async function saveInstructions() {
		if (instructionsBusy) return;
		const trimmed = instructions.trim();
		if (trimmed === savedInstructions) return;
		instructionsBusy = true;
		try {
			await putSettings({ globalInstructions: trimmed });
			savedInstructions = trimmed;
			toast.success(trimmed ? 'Instructions saved' : 'Instructions cleared');
		} catch (e) {
			toast.error(e instanceof Error ? e.message : 'Failed to save instructions');
		} finally {
			instructionsBusy = false;
		}
	}

	// Read-aloud volume, as a percentage; saved when the slider is released.
	let volume = $state(untrack(() => Math.round(data.settings.speechVolume * 100)));
	let savedVolume = untrack(() => data.settings.speechVolume);
	const playback = createSpeechPlayback({
		serverTts: () => data.serverTts,
		onerror: (message) => toast.error(message),
		volume: () => volume / 100,
		// A sample text, not chat content.
		privacy: () => ({ private: false })
	});
	onMount(() => playback.stop);

	async function saveVolume() {
		const next = volume / 100;
		if (next === savedVolume) return;
		try {
			await putSettings({ speechVolume: next });
			savedVolume = next;
		} catch (e) {
			toast.error(e instanceof Error ? e.message : 'Failed to save volume');
		}
	}

	const openuiTierLabels: Record<OpenUITier, string> = {
		essential: 'Essential',
		full: 'Full'
	};

	let openuiTier = $state<OpenUITier>(untrack(() => data.settings.openuiTier));
	let openuiTierBusy = $state(false);

	async function changeOpenUITier(value: OpenUITier) {
		if (openuiTierBusy || value === openuiTier) return;
		const previous = openuiTier;
		openuiTier = value;
		openuiTierBusy = true;
		try {
			await putSettings({ openuiTier: value });
		} catch (e) {
			openuiTier = previous;
			toast.error(e instanceof Error ? e.message : 'Failed to update interactive UI');
		} finally {
			openuiTierBusy = false;
		}
	}

	const instructionsDirty = $derived(instructions.trim() !== savedInstructions);
	guardUnsavedChanges(() => instructionsDirty);
</script>

<svelte:head><title>Conversation · Settings · Chatty</title></svelte:head>

<SettingsHeader
	title="Conversation"
	description="How the assistant responds and what the start screen suggests."
/>

<SettingsSection
	title="Response instructions"
	description="Tell the assistant how to respond, e.g. “never use emojis”. Added to every chat, on top of any per-conversation system prompt."
>
	<div class="flex flex-col gap-1.5">
		<Textarea
			bind:value={instructions}
			rows={4}
			maxlength={MAX_GLOBAL_INSTRUCTIONS_LENGTH}
			placeholder="e.g. Answer concisely and never use emojis."
			aria-label="Response instructions"
		/>
		<div class="flex justify-between gap-4 text-xs text-muted-foreground">
			<span>Leave empty for no global instructions.</span>
			<AnimatedNumber
				class="shrink-0 tabular-nums"
				value={instructions.length}
				suffix=" / {MAX_GLOBAL_INSTRUCTIONS_LENGTH.toLocaleString('en-US')}"
			/>
		</div>
	</div>
	<div class="flex items-center justify-end gap-2">
		{#if instructionsDirty && !instructionsBusy}
			<span class="mr-1 text-xs text-muted-foreground">Unsaved changes</span>
		{/if}
		<!-- Clearing only empties the field; Save commits it like any other edit. -->
		<Button
			variant="ghost"
			size="sm"
			onclick={() => (instructions = '')}
			disabled={instructionsBusy || !instructions}
		>
			Clear
		</Button>
		<Button size="sm" onclick={saveInstructions} disabled={instructionsBusy || !instructionsDirty}>
			{instructionsBusy ? 'Saving…' : 'Save'}
		</Button>
	</div>
</SettingsSection>

<SettingsSection
	title="Interactive UI"
	description="Charts, calculators, maps and other interactive parts the assistant can add to replies."
>
	{#snippet action()}
		<a
			href={resolve('/settings/interactive-ui')}
			class="text-sm whitespace-nowrap text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
			>Browse all components →</a
		>
	{/snippet}
	<SettingsRow
		label="Components"
		for="pref-openui-tier"
		description="What the assistant is taught to use. Essential covers the common components and keeps the prompt small for local models; Full adds every component and function, at the cost of a longer prompt on every request. Replies already written render either way."
		stack
	>
		<Select.Root
			type="single"
			value={openuiTier}
			onValueChange={(value) => changeOpenUITier(value as OpenUITier)}
		>
			<Select.Trigger id="pref-openui-tier" class="w-full sm:w-48" disabled={openuiTierBusy}>
				{openuiTierLabels[openuiTier]}
			</Select.Trigger>
			<Select.Content>
				{#each OPENUI_TIERS as option (option)}
					<Select.Item value={option}>{openuiTierLabels[option]}</Select.Item>
				{/each}
			</Select.Content>
		</Select.Root>
	</SettingsRow>
</SettingsSection>

<SettingsSection
	title="Read aloud"
	description="How replies sound when you use the read-aloud button."
>
	<SettingsRow label="Volume" for="speech-volume" stack>
		<div class="flex w-full items-center gap-3 sm:w-auto">
			<input
				id="speech-volume"
				type="range"
				min="0"
				max="100"
				step="5"
				bind:value={volume}
				onchange={saveVolume}
				aria-valuetext={`${volume}%`}
				class="h-2 w-full cursor-pointer accent-primary sm:w-48"
			/>
			<AnimatedNumber
				class="w-10 shrink-0 text-right text-sm text-muted-foreground tabular-nums"
				value={volume / 100}
				format="percent"
			/>
			<SpeechPreviewButton
				{playback}
				label="Test"
				text="This is how loud replies will be read aloud."
			/>
		</div>
	</SettingsRow>
</SettingsSection>

<SuggestionsEditor
	title="Chat suggestions"
	description="Quick-start chips on the home page in Chat mode; choosing one sends it."
	initial={data.settings.suggestions}
	defaults={DEFAULT_SUGGESTIONS}
	save={(suggestions) => putSettings({ suggestions })}
/>

<SuggestionsEditor
	title="Coding suggestions"
	description="Quick-start chips on the home page in Code mode; choosing one fills in the task so you can add details."
	initial={data.settings.codingSuggestions}
	defaults={DEFAULT_CODING_SUGGESTIONS}
	save={(codingSuggestions) => putSettings({ codingSuggestions })}
/>
