<script lang="ts">
	import { toast } from 'svelte-sonner';
	import { Button } from '$lib/components/ui/button/index.js';

	let {
		disabled = false,
		blockedReason,
		onclick
	}: {
		disabled?: boolean;
		/**
		 * Shown but not usable yet, with why as the tooltip (e.g. while dictating).
		 * Unlike `disabled` it keeps the tooltip, which a disabled button can't show.
		 */
		blockedReason?: string;
		onclick: () => void;
	} = $props();
</script>

<!--
	Voice mode sits where Send would be while the composer is empty. It carries a
	small copy of the voice bar's orb so it doesn't read as a second dictation mic:
	the mic types what you say, the orb starts a spoken conversation. A neutral
	pill, so the orb is the only colour and matches the bar it opens.
-->
<Button
	size="sm"
	variant={blockedReason ? 'outline' : 'secondary'}
	class={[
		'voice-mode gap-2 pr-3.5 pl-2.5 max-sm:gap-1.5 max-sm:pr-3 max-sm:pl-2',
		blockedReason && 'cursor-default text-foreground/70'
	]}
	{disabled}
	aria-disabled={blockedReason ? true : undefined}
	aria-label="Start voice mode"
	title={blockedReason ?? 'Voice mode: talk hands-free, replies are spoken'}
	onclick={() => {
		// Touch has no tooltip, so a tap says why instead.
		if (blockedReason) toast.info(blockedReason);
		else onclick();
	}}
>
	<span
		class={['mini-orb relative size-5 shrink-0 voice-orb', blockedReason && 'blocked']}
		aria-hidden="true"
	></span>
	<span>Voice</span>
</Button>

<style>
	/*
	 * A small, still-glossy cousin of the voice bar's liquid orb: a soft blob,
	 * breathing and slowly changing shape while it waits.
	 */
	.mini-orb {
		--glow: hsl(var(--voice-hue, 222) var(--voice-sat, 88%) 58%);
		border-radius: 58% 42% 55% 45% / 48% 56% 44% 52%;
		box-shadow:
			inset 0 0 0 1px hsl(var(--voice-hue, 222) var(--voice-sat, 88%) 82% / 0.6),
			0 0 0 1px color-mix(in srgb, var(--glow) 35%, transparent),
			0 2px 8px color-mix(in srgb, var(--glow) 40%, transparent);
		animation:
			idle 3.2s ease-in-out infinite,
			morph 6s ease-in-out infinite;
		transition:
			transform 200ms ease-out,
			box-shadow 200ms ease-out;
	}
	:global(.voice-mode:not([aria-disabled]):hover) .mini-orb {
		animation-play-state: paused;
		transform: scale(1.1);
		box-shadow:
			inset 0 0 0 1px hsl(var(--voice-hue, 222) var(--voice-sat, 88%) 82% / 0.6),
			0 0 0 1px color-mix(in srgb, var(--glow) 45%, transparent),
			0 2px 12px color-mix(in srgb, var(--glow) 60%, transparent);
	}
	/* Voice can't start yet: the orb's own "off" grey, gloss kept. */
	.mini-orb.blocked {
		--voice-hue: 220;
		--voice-sat: 6%;
		opacity: 0.85;
		box-shadow: none;
		animation: none;
	}
	@keyframes idle {
		0%,
		100% {
			transform: scale(0.92);
		}
		50% {
			transform: scale(1);
		}
	}
	@keyframes morph {
		0%,
		100% {
			border-radius: 58% 42% 55% 45% / 48% 56% 44% 52%;
		}
		50% {
			border-radius: 45% 55% 48% 52% / 55% 45% 56% 44%;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.mini-orb {
			animation: none;
			transition: none;
		}
	}
</style>
