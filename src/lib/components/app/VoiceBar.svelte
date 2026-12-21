<script lang="ts">
	import ArrowUpIcon from '@lucide/svelte/icons/arrow-up';
	import MicIcon from '@lucide/svelte/icons/mic';
	import MicOffIcon from '@lucide/svelte/icons/mic-off';
	import PhoneOffIcon from '@lucide/svelte/icons/phone-off';
	import SquareIcon from '@lucide/svelte/icons/square';
	import { onMount } from 'svelte';
	import type { VoiceMode, VoicePhase } from '$lib/state/voice-mode.svelte.js';
	import GooOrb from './GooOrb.svelte';

	let { voice }: { voice: VoiceMode } = $props();

	const LABELS: Record<VoicePhase, string> = {
		off: '',
		starting: 'Starting…',
		listening: 'Listening',
		hearing: 'Hearing you',
		transcribing: 'Got it',
		thinking: 'Thinking…',
		speaking: 'Speaking'
	};

	/** Kept short: they share a narrow column with the controls on phones. */
	const HINTS: Record<VoicePhase, string> = {
		off: '',
		starting: 'Allow the mic if asked',
		listening: 'Talk, then pause',
		hearing: 'Pause or tap Send when done',
		transcribing: 'One moment',
		thinking: 'Working on it',
		speaking: 'Talk to interrupt'
	};

	const phase = $derived(voice.phase);
	const answering = $derived(phase === 'thinking' || phase === 'speaking');
	const talking = $derived(phase === 'hearing' && !voice.muted);
	const mutedTurn = $derived(voice.muted && (phase === 'listening' || phase === 'hearing'));
	/**
	 * The bar grows into a composer while the user talks and until what they
	 * said is sent, so their words show at composer size; it settles back to a
	 * slim bar for the reply.
	 */
	const expanded = $derived(talking || phase === 'transcribing');

	/** The user paused: the turn is about to be sent. Polled, since the pause isn't reactive. */
	let sending = $state(false);
	$effect(() => {
		if (!talking) {
			sending = false;
			return;
		}
		let frame = 0;
		const tick = () => {
			const next = voice.readPause() > 0.05;
			if (next !== sending) sending = next;
			frame = requestAnimationFrame(tick);
		};
		frame = requestAnimationFrame(tick);
		return () => cancelAnimationFrame(frame);
	});

	const label = $derived(mutedTurn ? 'Muted' : sending ? 'Sending…' : LABELS[phase]);
	const hint = $derived(mutedTurn ? 'Unmute to keep talking' : HINTS[phase]);
	const caption = $derived(
		phase === 'hearing'
			? voice.interim
			: phase === 'transcribing' || phase === 'thinking'
				? voice.lastHeard
				: ''
	);
	const orbLabel = $derived(
		phase === 'speaking'
			? 'Interrupt the reply'
			: phase === 'thinking'
				? 'Cancel the reply'
				: phase === 'listening' || phase === 'hearing'
					? 'Done talking'
					: phase === 'transcribing'
						? 'Transcribing what you said'
						: 'Starting voice mode'
	);

	let orb: HTMLButtonElement | undefined = $state();
	let pressed = $state(false);
	const orbIdle = $derived(phase === 'starting' || phase === 'transcribing');

	onMount(() => {
		if (!document.activeElement || document.activeElement === document.body) orb?.focus();
	});
</script>

{#snippet control(
	label: string,
	text: string,
	title: string,
	onclick: () => void,
	icon: typeof MicIcon,
	look: 'default' | 'pressed' | 'strong' | 'quiet' = 'default',
	toggled?: boolean,
	labelled = false,
	keys?: string
)}
	{@const Icon = icon}
	<button
		type="button"
		class={[
			'inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-full text-sm font-medium transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
			labelled ? 'px-4' : 'max-sm:w-11 sm:px-4',
			{
				default: 'bg-muted text-foreground hover:bg-accent',
				pressed: 'bg-warning/15 text-warning-foreground hover:bg-warning/20 dark:text-warning',
				strong: 'bg-foreground text-background hover:bg-foreground/85',
				quiet: 'border text-foreground hover:bg-accent'
			}[look]
		]}
		aria-label={label}
		aria-pressed={toggled}
		aria-keyshortcuts={keys}
		{title}
		{onclick}
	>
		<Icon class={labelled ? 'size-4' : 'size-5 sm:size-4'} />
		<span class={labelled ? '' : 'max-sm:hidden'}>{text}</span>
	</button>
{/snippet}

<!-- Holds the composer's (empty) height in the layout; the bar grows upward over the chat. -->
<div class="voice-slot relative min-h-[114px]">
	<div
		class="voice-bar absolute inset-x-0 bottom-0 rounded-3xl border bg-card shadow-xs"
		data-expanded={expanded || undefined}
		role="group"
		aria-label="Voice mode"
	>
		<div class="status flex min-w-0 flex-col justify-center gap-0.5">
			<span
				class={['label font-medium', caption && !expanded && 'text-muted-foreground']}
				role="status"
				aria-live="polite"
				>{label}<span class="sr-only"
					>{phase === 'thinking' && voice.lastHeard ? `. You said: ${voice.lastHeard}` : ''}</span
				></span
			>
			{#if caption}
				<p class={['caption', phase === 'hearing' ? 'text-foreground' : 'text-foreground/80']}>
					{caption}
				</p>
			{:else}
				<span class="hint text-muted-foreground">{hint}</span>
			{/if}
		</div>

		<div class="controls flex items-center gap-2">
			{#if answering}
				{@render control(
					phase === 'speaking' ? 'Stop the reply' : 'Cancel the reply',
					'Stop',
					phase === 'speaking' ? 'Stop the reply and talk' : 'Cancel the reply',
					() => voice.tap(),
					SquareIcon,
					'strong',
					undefined,
					true
				)}
			{:else if talking}
				{@render control(
					'Send what you said',
					'Send',
					'Send now instead of waiting for a pause',
					() => voice.tap(),
					ArrowUpIcon,
					'strong',
					undefined,
					true
				)}
			{:else}
				{@render control(
					'Mute microphone',
					voice.muted ? 'Unmute' : 'Mute',
					voice.muted ? 'Unmute microphone' : 'Mute microphone',
					() => voice.setMuted(!voice.muted),
					voice.muted ? MicOffIcon : MicIcon,
					voice.muted ? 'pressed' : 'default',
					voice.muted,
					true
				)}
			{/if}
			{@render control(
				'End voice mode',
				'End',
				'End voice mode (Esc)',
				() => voice.stop(),
				PhoneOffIcon,
				'quiet',
				undefined,
				false,
				'Escape'
			)}
		</div>

		<button
			bind:this={orb}
			type="button"
			class="orb-button cursor-pointer rounded-full outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-disabled:cursor-default"
			aria-label={orbLabel}
			aria-disabled={orbIdle || undefined}
			onpointerdown={() => (pressed = true)}
			onpointerup={() => (pressed = false)}
			onpointerleave={() => (pressed = false)}
			onpointercancel={() => (pressed = false)}
			onclick={() => {
				if (!orbIdle) voice.tap();
			}}
		>
			<GooOrb
				{phase}
				muted={voice.muted}
				interim={voice.interim}
				{pressed}
				readLevel={voice.readLevel}
				readPause={voice.readPause}
			/>
		</button>
	</div>
</div>

<style>
	@property --d {
		syntax: '<length>';
		inherits: true;
		initial-value: 56px;
	}

	/*
	 * One element, two arrangements. Compact: orb left, status, controls right.
	 * Expanded: the bar grows upward, the words get composer-sized, the orb
	 * glides into the top-right corner (poking out) and the controls drop to the
	 * bottom row. It grows fast with a little overshoot and settles back slower.
	 */
	.voice-bar {
		--grow: 0.3s cubic-bezier(0.2, 0.9, 0.3, 1.12);
		--shrink: 0.42s cubic-bezier(0.3, 0.7, 0.2, 1);
		--t: var(--shrink);
		--d: 56px;
		height: 114px;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		align-content: center;
		gap: 0.5rem 0.75rem;
		padding: 0.625rem 0.75rem 0.625rem calc(var(--d) + 28px);
		animation: voice-in 160ms ease-out;
		transition:
			height var(--t),
			padding var(--t),
			border-color 300ms;
	}
	.status {
		flex: 1 1 0;
	}
	.label {
		font-size: 0.875rem;
		transition: font-size var(--t);
	}
	.caption,
	.hint {
		display: -webkit-box;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		overflow: hidden;
		line-height: 1.35;
	}
	.caption {
		font-size: 0.875rem;
		transition: font-size var(--t);
	}
	.hint {
		font-size: 13px;
	}
	.controls {
		flex: none;
		margin-left: auto;
	}
	.orb-button {
		position: absolute;
		left: 14px;
		top: 50%;
		width: var(--d);
		height: var(--d);
		transform: translateY(-50%);
		transition:
			--d var(--t),
			left var(--t),
			top var(--t),
			transform var(--t);
	}

	.voice-bar[data-expanded] {
		--t: var(--grow);
		--d: 60px;
		height: 172px;
		align-content: space-between;
		padding: 0.875rem 0.75rem 0.625rem 1.125rem;
		border-color: color-mix(in srgb, var(--info) 40%, var(--border));
	}
	[data-expanded] .status {
		flex-basis: 100%;
		padding-right: 72px;
		justify-content: flex-start;
	}
	[data-expanded] .label {
		font-size: 0.75rem;
		color: var(--muted-foreground);
	}
	[data-expanded] .caption {
		font-size: 1.0625rem;
		-webkit-line-clamp: 3;
		line-clamp: 3;
		margin-top: 0.125rem;
	}
	[data-expanded] .orb-button {
		left: calc(100% - var(--d) - 16px);
		top: -24px;
		transform: none;
	}

	@media (min-width: 640px) {
		.voice-bar {
			--d: 64px;
		}
		.voice-bar[data-expanded] {
			--d: 64px;
			height: 180px;
		}
		[data-expanded] .caption {
			font-size: 1.125rem;
		}
	}

	@keyframes voice-in {
		from {
			opacity: 0;
			transform: translateY(4px);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.voice-bar,
		.voice-bar * {
			animation: none !important;
			transition: none !important;
		}
	}
</style>
