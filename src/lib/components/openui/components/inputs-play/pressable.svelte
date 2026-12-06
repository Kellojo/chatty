<script lang="ts">
	import CheckIcon from '@lucide/svelte/icons/check';
	import RenderNode from '../../render-node.svelte';
	import { CHOICE_SELECTED } from '../controls.js';
	import { getOpenUIRuntime, isActionPlan, type OpenUIComponentProps } from '../../context.js';

	let {
		props
	}: OpenUIComponentProps<{ children?: unknown; action?: unknown; selected?: unknown }> = $props();

	const runtime = getOpenUIRuntime();
	const actionable = $derived(isActionPlan(props.action));
	const disabled = $derived(runtime.streaming || !actionable);
	const selected = $derived(typeof props.selected === 'boolean' ? props.selected : undefined);
	let el = $state<HTMLElement>();
	// Selected: the shared choice style (as RadioGroup cards) and a check in the corner.
	const TILE = `relative flex min-w-0 flex-col gap-2 rounded-2xl border border-border bg-card p-3 text-sm text-card-foreground shadow-xs transition-[color,box-shadow,background-color,border-color] outline-none select-none ${CHOICE_SELECTED}`;

	function press() {
		if (!disabled) runtime.runAction(props.action, el?.textContent?.trim() ?? '');
	}

	// A click on a control inside (a Button, a Link) is that control's, not the tile's.
	function onclick(event: MouseEvent) {
		const target = event.target as Element;
		if (target.closest('button,a,input,select,textarea,label,[role=button]') === el) press();
	}

	function onkeydown(event: KeyboardEvent) {
		if (event.target !== el || (event.key !== 'Enter' && event.key !== ' ')) return;
		event.preventDefault();
		press();
	}
</script>

{#snippet content()}
	<RenderNode value={props.children} />
	{#if selected}
		<span
			aria-hidden="true"
			data-selected-check
			class="absolute top-2 right-2 grid size-5 place-items-center rounded-full bg-primary text-primary-foreground"
		>
			<CheckIcon class="size-3" strokeWidth={3} />
		</span>
	{/if}
{/snippet}

{#if actionable}
	<!-- A div, not a button: the tile may hold any component, controls included. -->
	<div
		bind:this={el}
		role="button"
		tabindex="0"
		aria-pressed={selected}
		aria-disabled={disabled || undefined}
		data-selected={selected || undefined}
		class="{TILE} cursor-pointer hover:not-data-selected:border-foreground/25 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30 active:translate-y-px aria-disabled:cursor-default"
		{onclick}
		{onkeydown}
	>
		{@render content()}
	</div>
{:else}
	<div data-selected={selected || undefined} class={TILE}>{@render content()}</div>
{/if}
