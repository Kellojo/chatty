<script lang="ts">
	import RotateCwIcon from '@lucide/svelte/icons/rotate-cw';
	import RenderNode from '../../render-node.svelte';
	import type { OpenUIComponentProps } from '../../context.js';
	import { str } from '../values.js';

	let { props }: OpenUIComponentProps<{ front?: unknown; back?: unknown; hint?: unknown }> =
		$props();

	let flipped = $state(false);
	const hint = $derived(str(props.hint));
	let el = $state<HTMLElement>();

	// A click on a control on the card (a Button, a Link) is that control's, not the card's.
	function onclick(event: MouseEvent) {
		if (
			(event.target as Element).closest('button,a,input,select,textarea,label,[role=button]') === el
		)
			flipped = !flipped;
	}

	function onkeydown(event: KeyboardEvent) {
		if (event.target !== el || (event.key !== 'Enter' && event.key !== ' ')) return;
		event.preventDefault();
		flipped = !flipped;
	}
</script>

<!--
	Both faces share one grid cell, so the card is as tall as the taller one (and fills
	its Grid cell, so a row of cards lines up). The
	hidden face is `inert` and aria-hidden: only the side in view is read and focusable.
	Reduced motion swaps the faces with a quick fade instead of turning the card.
-->
{#snippet face(value: unknown)}
	{#if typeof value === 'string' || typeof value === 'number'}
		<span class="text-lg leading-7 font-semibold text-balance wrap-break-word">{value}</span>
	{:else}
		<span class="flex w-full min-w-0 flex-col gap-2 text-left"><RenderNode {value} /></span>
	{/if}
{/snippet}

<!-- The flip affordance, on both faces: a chip with the turn icon at the foot ("Tap to flip"),
     with the hint, labelled as one, above it on the front. The back's is only visual:
     aria-pressed already says it. -->
{#snippet flip(text: string, hint?: string, hidden = false)}
	{#if hint}<span class="text-xs text-balance text-muted-foreground">Hint: {hint}</span>{/if}
	<span
		aria-hidden={hidden || undefined}
		data-flip-chip
		class="inline-flex items-center gap-1 rounded-full border border-border/70 bg-background/70 px-2 py-0.5 text-xs font-medium text-muted-foreground transition-colors group-hover/flashcard:border-foreground/25 group-hover/flashcard:text-foreground dark:bg-foreground/6"
		><RotateCwIcon aria-hidden="true" class="size-3" />{text}</span
	>
{/snippet}

<!-- A div, not a button: a face may hold any component, controls included. -->
<div
	bind:this={el}
	role="button"
	tabindex="0"
	aria-pressed={flipped}
	data-flipped={flipped || undefined}
	class="group/flashcard block h-full w-full max-w-sm min-w-0 cursor-pointer rounded-2xl text-card-foreground transition-transform outline-none select-none [perspective:1000px] focus-visible:ring-3 focus-visible:ring-ring/50 active:translate-y-px motion-reduce:transition-none"
	{onclick}
	{onkeydown}
>
	<span
		class="flashcard-inner grid h-full min-h-28 transition-transform duration-500 ease-out [transform-style:preserve-3d] group-data-flipped/flashcard:[transform:rotateY(180deg)] motion-reduce:transition-none motion-reduce:group-data-flipped/flashcard:[transform:none]"
	>
		<span
			class="flashcard-face relative col-start-1 row-start-1 flex flex-col items-center justify-center gap-2 rounded-2xl border border-border bg-card p-4 text-center shadow-xs transition-shadow [backface-visibility:hidden] group-hover/flashcard:shadow-sm dark:border-foreground/15"
			aria-hidden={flipped}
			inert={flipped}
			data-face="front"
		>
			{@render face(props.front)}
			{@render flip('Tap to flip', hint)}
		</span>
		<span
			class="flashcard-face relative col-start-1 row-start-1 flex [transform:rotateY(180deg)] flex-col items-center justify-center gap-2 rounded-2xl border border-primary/30 bg-muted/40 p-4 text-center shadow-xs transition-shadow [backface-visibility:hidden] group-hover/flashcard:shadow-sm motion-reduce:[transform:none]"
			aria-hidden={!flipped}
			inert={!flipped}
			data-face="back"
		>
			{@render face(props.back)}
			{@render flip('Tap to flip back', undefined, true)}
		</span>
	</span>
</div>

<style>
	/* Reduced motion: no turn, the face in view fades in over the other. */
	@media (prefers-reduced-motion: reduce) {
		.flashcard-face {
			transition: opacity 150ms;
		}
		.flashcard-face[aria-hidden='true'] {
			opacity: 0;
		}
	}
</style>
