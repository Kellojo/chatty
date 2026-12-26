<script lang="ts">
	// The agent's mouse on a browser preview: glides to each spot it points at,
	// ripples on a click and shrinks a little while it rests. Its colours are
	// fixed, not the theme's: it lies on top of web pages of any colour, so
	// everything pairs blue with white and shows on light and dark alike.
	import MousePointer2Icon from '@lucide/svelte/icons/mouse-pointer-2';
	import type { PreviewPointer } from '$lib/coding-preview.js';

	let {
		pointer,
		left,
		top,
		small = false
	}: {
		pointer: PreviewPointer;
		left: number;
		top: number;
		/** For a page shown much smaller than it is, so the cursor doesn't cover what it clicks. */
		small?: boolean;
	} = $props();

	const ACTIVE_MS = 700;

	let restingSequence = $state<number | null>(null);
	const resting = $derived(restingSequence === pointer.sequence);

	$effect(() => {
		const sequence = pointer.sequence;
		const timer = setTimeout(() => (restingSequence = sequence), ACTIVE_MS);
		return () => clearTimeout(timer);
	});
</script>

<!-- A point: everything inside is placed around the spot the agent points at. -->
<div
	class="pointer-events-none absolute top-0 left-0 size-0 transition-transform duration-150 ease-out will-change-transform motion-reduce:transition-none"
	style:transform="translate3d({left}px, {top}px, 0)"
	aria-hidden="true"
	data-agent-cursor
>
	<!-- On a small page the ring shrinks more than the arrow: it must not hide the button it marks. -->
	<div class={small ? 'scale-[0.65]' : ''}>
		{#key pointer.sequence}
			{#if pointer.phase === 'click'}
				<span
					class="ripple absolute -top-[18px] -left-[18px] size-9 rounded-full border-2 border-blue-500 ring-[1.5px] ring-white"
				></span>
			{/if}
		{/key}
	</div>
	<div class={small ? 'scale-[0.8]' : ''}>
		<div
			class="absolute top-0 left-0 origin-top-left transition-transform duration-200 ease-out motion-reduce:transition-none {resting
				? 'scale-75'
				: ''}"
		>
			<!-- Shifted so the arrow's tip, not the icon's corner, is on the spot. -->
			<MousePointer2Icon
				class="arrow size-6 -translate-x-[3.5px] -translate-y-[3.5px] fill-blue-500 stroke-white stroke-2"
			/>
		</div>
	</div>
</div>

<style>
	[data-agent-cursor] :global(.arrow) {
		filter: drop-shadow(0 0 0.75px rgb(0 0 0 / 0.6)) drop-shadow(0 1px 2px rgb(0 0 0 / 0.25));
	}
	.ripple {
		filter: drop-shadow(0 0 1px rgb(0 0 0 / 0.35));
		animation: ripple 400ms ease-out forwards;
	}
	@keyframes ripple {
		from {
			transform: scale(0.4);
			opacity: 1;
		}
		70% {
			opacity: 1;
		}
		to {
			transform: scale(1.35);
			opacity: 0;
		}
	}
	/* Still says "clicked", without growing. */
	@media (prefers-reduced-motion: reduce) {
		.ripple {
			animation: ripple-fade 300ms ease-out forwards;
		}
	}
	@keyframes ripple-fade {
		60% {
			opacity: 1;
		}
		to {
			opacity: 0;
		}
	}
</style>
