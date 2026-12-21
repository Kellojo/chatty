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
		starting: 'Allow the mic',
		listening: 'Just talk',
		hearing: 'Pause to send',
		transcribing: 'One moment',
		thinking: 'Working on it',
		speaking: 'Talk to cut in'
	};

	const phase = $derived(voice.phase);
	const answering = $derived(phase === 'thinking' || phase === 'speaking');
	const talking = $derived(phase === 'hearing' && !voice.muted);
	const mutedTurn = $derived(voice.muted && (phase === 'listening' || phase === 'hearing'));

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
	const hint = $derived(mutedTurn ? 'Mic is off' : HINTS[phase]);
	const caption = $derived(
		phase === 'hearing' || phase === 'transcribing'
			? voice.interim
			: phase === 'thinking'
				? voice.lastHeard
				: ''
	);
	const words = $derived(caption.split(/\s+/).filter(Boolean));
	/**
	 * The bar grows into a composer once there are words to show and until they
	 * are sent; it settles back to a slim bar for the reply. Without words (a
	 * server model has none until the first pause) it stays slim.
	 */
	const expanded = $derived((talking || phase === 'transcribing') && words.length > 0);
	/** Heights of the words and of the room they get: more words than fit fade out. */
	let textHeight = $state(0);
	let roomHeight = $state(0);
	/** Lines of words the expanded bar makes room for. */
	const rows = $derived(Math.min(3, Math.max(1, Math.round(textHeight / 24))));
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
		style:--rows={rows}
		data-talking={talking || undefined}
		role="group"
		aria-label="Voice mode"
	>
		<div class="status flex min-w-0 flex-col justify-center gap-0.5">
			<span
				class={['label font-medium', caption && !expanded && 'text-muted-foreground']}
				aria-hidden="true"
				>{#key mutedTurn || phase}<span class="label-text">{label}</span>{/key}</span
			>
			<!-- Its own text: "Sending…" comes and goes with every pause, too often to announce. -->
			<span class="sr-only" role="status" aria-live="polite"
				>{mutedTurn ? 'Muted' : LABELS[phase]}{phase === 'thinking' && voice.lastHeard
					? ` You said: ${voice.lastHeard}`
					: ''}</span
			>
			{#if words.length > 0}
				<div
					class={['caption', phase === 'thinking' ? 'text-foreground/80' : 'text-foreground']}
					data-overflows={textHeight > roomHeight + 1 || undefined}
					bind:clientHeight={roomHeight}
				>
					<p bind:clientHeight={textHeight}>
						{#each words as word, i (i)}<span class="word">{word + ' '}</span>{/each}
					</p>
				</div>
			{:else}
				{#key hint}<span class="hint text-muted-foreground">{hint}</span>{/key}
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
			{:else if phase !== 'transcribing' && phase !== 'starting'}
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
			class="orb-button cursor-pointer rounded-full outline-offset-8 outline-foreground focus-visible:outline-2 aria-disabled:cursor-default"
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
				{pressed}
				readLevel={voice.readLevel}
				readPause={voice.readPause}
				readReply={voice.readReply}
			/>
		</button>
	</div>
</div>

<style>
	/*
	 * One element, two arrangements. Compact: orb left, status, controls right.
	 * Expanded: the bar grows upward, the words get composer-sized and the
	 * controls drop to the bottom row. The orb never moves, so the eye can stay
	 * on it. It grows fast with a little overshoot and settles back slower.
	 */
	.voice-bar {
		--grow: 0.3s cubic-bezier(0.2, 0.9, 0.3, 1.12);
		--shrink: 0.36s cubic-bezier(0.3, 0.7, 0.2, 1);
		--t: var(--shrink);
		--d: 56px;
		height: 114px;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		align-content: center;
		gap: 0.5rem 0.75rem;
		padding: 0.625rem 0.75rem 0.625rem calc(var(--d) + 46px);
		animation: voice-in 160ms ease-out;
		transition:
			height var(--t),
			border-color 300ms;
	}
	.status {
		flex: 1 1 0;
	}
	.label {
		font-size: 0.875rem;
	}
	.label-text {
		display: inline-block;
		animation: text-in 180ms ease-out;
	}
	.caption {
		--lines: 2;
		display: flex;
		flex-direction: column;
		max-height: calc(var(--lines) * 1.35em);
		overflow: hidden;
		font-size: 0.875rem;
		line-height: 1.35;
		transition: font-size var(--t);
	}
	.caption > p {
		flex: none;
	}
	.voice-bar:not([data-expanded]) .caption > p {
		display: -webkit-box;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: var(--lines);
		line-clamp: var(--lines);
		overflow: hidden;
	}
	[data-expanded] .caption[data-overflows] {
		mask-image: linear-gradient(to bottom, transparent, #000 1.35em);
	}
	.word {
		animation: word-in 160ms ease-out backwards;
	}
	.hint {
		font-size: 13px;
		line-height: 1.35;
		animation: text-in 180ms ease-out;
	}
	.controls {
		flex: none;
		margin-left: auto;
	}
	.orb-button {
		position: absolute;
		left: 22px;
		/* Centred in the slim bar, and staying there while it grows upward. */
		bottom: calc((112px - var(--d)) / 2);
		width: var(--d);
		height: var(--d);
	}

	.voice-bar[data-expanded] {
		--t: var(--grow);
		height: calc(103px + var(--rows) * 23px);
		align-content: space-between;
		padding-top: 0.875rem;
	}
	.voice-bar[data-talking] {
		border-color: color-mix(in srgb, var(--info) 40%, var(--border));
	}
	[data-expanded] .status {
		flex-basis: 100%;
		padding-right: 0.375rem;
		justify-content: flex-start;
	}
	[data-expanded] .label {
		font-size: 0.75rem;
		color: var(--muted-foreground);
	}
	[data-expanded] .caption {
		font-size: 1.0625rem;
		--lines: 3;
		/* While talking the newest words stay in view: longer text runs out at the top. */
		justify-content: flex-end;
		margin-top: 0.125rem;
	}
	@media (max-width: 639px) {
		.voice-bar {
			column-gap: 0.5rem;
			padding-left: calc(var(--d) + 40px);
		}
		.voice-bar:not([data-expanded]) .caption {
			--lines: 4;
			font-size: 13px;
		}
		.orb-button {
			left: 17px;
		}
	}

	@media (min-width: 640px) {
		.voice-bar {
			--d: 64px;
		}
		.voice-bar[data-expanded] {
			height: calc(107px + var(--rows) * 24.3px);
		}
		[data-expanded] .caption {
			font-size: 1.125rem;
		}
	}

	@keyframes text-in {
		from {
			opacity: 0;
			transform: translateY(3px);
		}
	}
	@keyframes word-in {
		from {
			opacity: 0;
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
