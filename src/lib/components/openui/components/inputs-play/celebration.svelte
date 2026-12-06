<script lang="ts">
	import type { Attachment } from 'svelte/attachments';
	import { getOpenUIRuntime, type OpenUIComponentProps } from '../../context.js';

	let { props }: OpenUIComponentProps<{ when?: unknown }> = $props();

	const runtime = getOpenUIRuntime();
	const COLORS = ['--chart-1', '--chart-2', '--chart-3', '--chart-4', '--chart-5', '--primary'];
	const PIECES = 70;
	/** Longest piece: delay 360ms + 2100ms fall. The burst is gone after it, never looping. */
	const BURST_MS = 2600;

	/** Bumped per burst: each one is a fresh set of pieces. */
	let burst = $state(0);
	let was: boolean | null = null;
	// Only what the user did fires it: a saved chat reopening with the condition already true stays quiet.
	let acted = false;

	const reducedMotion = () =>
		typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

	$effect(() => {
		const act = () => (acted = true);
		document.addEventListener('pointerdown', act, true);
		document.addEventListener('keydown', act, true);
		return () => {
			document.removeEventListener('pointerdown', act, true);
			document.removeEventListener('keydown', act, true);
		};
	});

	// Fires when the condition turns truthy ("false" too is false), never while the program streams.
	$effect(() => {
		const now = Boolean(props.when) && props.when !== 'false';
		if (runtime.streaming) return;
		if (was === false && now && acted && !reducedMotion()) burst++;
		was = now;
	});

	$effect(() => {
		if (!burst) return;
		const timer = setTimeout(() => (burst = 0), BURST_MS);
		return () => clearTimeout(timer);
	});

	/** Over the whole page, outside any card's clipping or transform. */
	const portal: Attachment<HTMLElement> = (el) => {
		document.body.appendChild(el);
		return () => el.remove();
	};

	// Spread by fixed strides rather than at random: every burst looks alike, and tests can rely on it.
	const pieces = Array.from({ length: PIECES }, (_, i) => ({
		left: (i * 37) % 100,
		color: COLORS[i % COLORS.length],
		delay: (i % 10) * 40,
		duration: 1200 + ((i * 53) % 900),
		drift: ((i * 71) % 200) - 100,
		spin: (i * 97) % 720,
		round: i % 3 === 0
	}));
</script>

{#key burst}
	{#if burst}
		<div
			{@attach portal}
			class="openui-confetti pointer-events-none fixed inset-0 z-[100] overflow-hidden"
			aria-hidden="true"
			data-openui-celebration
		>
			{#each pieces as p, i (i)}
				<i
					class="openui-confetti-piece"
					class:round={p.round}
					style="left: {p.left}%; background: var({p.color}); animation-delay: {p.delay}ms; animation-duration: {p.duration}ms; --drift: {p.drift}px; --spin: {p.spin}deg"
				></i>
			{/each}
		</div>
	{/if}
{/key}

<style>
	.openui-confetti-piece {
		position: absolute;
		top: -1rem;
		width: 0.5rem;
		height: 0.75rem;
		border-radius: 2px;
		opacity: 0;
		animation-name: openui-confetti-fall;
		animation-timing-function: cubic-bezier(0.25, 0.6, 0.5, 1);
		animation-fill-mode: forwards;
		animation-iteration-count: 1;
	}
	.openui-confetti-piece.round {
		width: 0.5rem;
		height: 0.5rem;
		border-radius: 9999px;
	}
	@keyframes openui-confetti-fall {
		0% {
			opacity: 1;
			transform: translate3d(0, 0, 0) rotate(0deg);
		}
		80% {
			opacity: 1;
		}
		100% {
			opacity: 0;
			transform: translate3d(var(--drift), 105vh, 0) rotate(var(--spin));
		}
	}
	/* Belt and braces: the script never starts a burst then, and none would move. */
	@media (prefers-reduced-motion: reduce) {
		.openui-confetti {
			display: none;
		}
	}
</style>
