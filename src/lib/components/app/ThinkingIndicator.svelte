<script lang="ts">
	import { untrack } from 'svelte';
	import ShieldIcon from '@lucide/svelte/icons/shield';
	import { fade } from 'svelte/transition';
	import { cn } from '$lib/utils.js';
	import LiveElapsed from './LiveElapsed.svelte';

	/** How long a privacy check's label stays at least, so a quick one can be read. */
	const CHECK_MIN_MS = 1000;

	/**
	 * The app's `>_` mark with a blinking cursor, a shimmering label, and a live timer when `since` is known.
	 * While the automatic privacy check holds up the turn (`checking`), a shield and what it does stand in.
	 */
	let {
		since = null,
		checking = null,
		class: className
	}: {
		since?: number | null;
		/** Which privacy check holds up the turn: the new message's, or the previous reply's. */
		checking?: 'message' | 'reply' | null;
		class?: string;
	} = $props();

	/**
	 * The check the line shows. A quick check (a fraction of a second) is still
	 * shown long enough to read, instead of flashing past.
	 */
	let shown = $state<'message' | 'reply' | null>(untrack(() => checking));
	let shownAt = 0;
	$effect(() => {
		const now = checking;
		if (now) {
			if (untrack(() => shown) === null) shownAt = Date.now();
			shown = now;
			return;
		}
		const left = CHECK_MIN_MS - (Date.now() - shownAt);
		if (left <= 0) {
			shown = null;
			return;
		}
		const timer = setTimeout(() => (shown = null), left);
		return () => clearTimeout(timer);
	});

	const label = $derived(
		shown === 'message'
			? 'Checking your message for private data'
			: shown === 'reply'
				? 'Checking the last reply for private data'
				: 'Thinking'
	);

	// Type in only when the wait just began, not when remounting into one already under way
	// (e.g. switching back to a chat that's been thinking for minutes).
	const fresh = untrack(() => since === null || Date.now() - since < 1000);
</script>

<!-- Not a live region: it mounts with its text, which screen readers often skip. ChatView announces instead. -->
<!-- Same tone, icon slot and timer as the live "Thinking" activity row, so the handoff doesn't jump. -->
<div
	class={cn('thinking flex items-center gap-2.5 text-sm text-foreground/80', className)}
	class:thinking-settled={!fresh}
>
	<span class="flex size-5 shrink-0 items-center justify-center" aria-hidden="true">
		{#if shown}
			<span class="flex" in:fade={{ duration: 150 }}>
				<ShieldIcon class="size-3.5 text-sky-700 motion-safe:animate-pulse dark:text-sky-400" />
			</span>
		{:else}
			<svg
				in:fade={{ duration: 150 }}
				class="size-3.5"
				viewBox="0 0 24 24"
				fill="none"
				stroke="currentColor"
				stroke-width="2.25"
				stroke-linecap="round"
				stroke-linejoin="round"
			>
				<polyline points="4 17 10 11 4 5" />
				<line class="thinking-cursor" x1="12" x2="20" y1="19" y2="19" />
			</svg>
		{/if}
	</span>
	<!-- The label types itself in behind the cursor, then the timer joins it. A new label
	     (the privacy check handing over to the model) types itself in again. -->
	{#key label}
		<span class="thinking-typed" style:--thinking-chars={label.length}
			><span class="text-shimmer font-medium" data-thinking-label>{label}</span></span
		>
	{/key}
	{#if since !== null}
		<LiveElapsed {since} class="thinking-after text-xs text-muted-foreground" />
	{/if}
</div>

<style>
	/*
	 * On mount, "Thinking" types itself in behind a solid cursor (~40ms a letter), then the
	 * timer joins, the shimmer starts and the cursor begins to blink, all on the same beat.
	 * The blink is caret-like: on longer than off, so the mark keeps reading as `>_`, with
	 * ~50ms fades that soften the snap without turning it into a pulse, twice per sweep.
	 * With reduced motion nothing types or sweeps and the cursor eases gently instead of
	 * flashing; in high-contrast modes it stays solid.
	 */
	.thinking {
		--thinking-typed: 320ms;
		--thinking-chars: 8;
	}

	.thinking-settled {
		--thinking-typed: 0ms;
	}

	.thinking-settled .thinking-typed,
	.thinking-settled :global(.thinking-after) {
		animation: none;
	}

	.thinking-cursor {
		animation: thinking-blink 1.2s linear var(--thinking-typed) infinite;
	}

	@keyframes thinking-blink {
		/* Fades centre on 60% and 98%: on for ~62% of the cycle. */
		0%,
		58% {
			opacity: 1;
		}
		62%,
		96% {
			opacity: 0;
		}
	}

	/*
	 * Revealed a letter's width at a time; the inset overhangs vertically so descenders never
	 * clip, and the clip goes away once typed (backwards fill) rather than lingering.
	 */
	.thinking-typed {
		/* 40ms a letter, a long label in at most 640ms. */
		animation: thinking-type min(calc(var(--thinking-chars) * 40ms), 640ms)
			steps(var(--thinking-chars), end) backwards;
	}

	.thinking-typed > :global(.text-shimmer) {
		animation-delay: var(--thinking-typed);
	}

	@keyframes thinking-type {
		from {
			clip-path: inset(-0.25em 100% -0.25em 0);
		}
		to {
			clip-path: inset(-0.25em 0 -0.25em 0);
		}
	}

	.thinking :global(.thinking-after) {
		animation: thinking-after 200ms ease-out var(--thinking-typed) both;
	}

	@keyframes thinking-after {
		from {
			opacity: 0;
		}
	}

	@keyframes thinking-ease {
		50% {
			opacity: 0.5;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.thinking-cursor {
			animation: thinking-ease 2.4s ease-in-out infinite;
		}

		.thinking-typed,
		.thinking :global(.thinking-after) {
			animation: none;
		}
	}

	@media (forced-colors: active) {
		.thinking-cursor {
			animation: none;
		}
	}
</style>
