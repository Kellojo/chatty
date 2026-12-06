<script lang="ts">
	import { getOpenUIRuntime, resolveField, type OpenUIComponentProps } from '../../context.js';
	import { SEGMENT_CHECKED } from '../controls.js';
	import { str } from '../values.js';
	import { choices } from './options.js';
	import { radioKeys } from './radio-keys.js';

	let {
		props,
		node
	}: OpenUIComponentProps<{
		value?: unknown;
		options?: unknown;
		block?: unknown;
		label?: unknown;
	}> = $props();

	const runtime = getOpenUIRuntime();
	const options = $derived(choices(props.options));
	const field = $derived(resolveField<string | null>(runtime, node, props.value));
	const value = $derived(str(field.value) ?? '');
	const label = $derived(str(props.label));
	// The checked option takes the tab stop; with none checked, the first does.
	const tabStop = $derived(options.some((o) => o.value === value) ? value : options[0]?.value);
	const id = $props.id();
</script>

<div class="flex min-w-0 flex-col gap-1.5">
	{#if label}<span id="{id}-label" class="text-sm font-medium text-foreground">{label}</span>{/if}
	<div
		role="radiogroup"
		tabindex="-1"
		aria-label={label ? undefined : 'Choose'}
		aria-labelledby={label ? `${id}-label` : undefined}
		aria-disabled={runtime.streaming || undefined}
		class="flex max-w-full gap-0.5 overflow-x-auto rounded-full bg-muted p-0.5 inset-ring inset-ring-input {props.block ===
		true
			? 'w-full'
			: 'w-fit'}"
		onkeydown={radioKeys((v) => field.set(v), runtime.streaming)}
	>
		{#each options as option (option.value)}
			{@const checked = option.value === value}
			<button
				type="button"
				role="radio"
				aria-checked={checked}
				data-value={option.value}
				tabindex={option.value === tabStop ? 0 : -1}
				disabled={runtime.streaming}
				class="h-8 min-w-0 shrink-0 rounded-full border border-transparent px-3.5 text-sm font-medium whitespace-nowrap text-foreground/70 transition-[color,box-shadow,background-color,border-color] outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/30 disabled:pointer-events-none disabled:opacity-60 pointer-coarse:h-9 {SEGMENT_CHECKED} {props.block ===
				true
					? 'flex-1'
					: ''}"
				onclick={() => field.set(option.value)}>{option.label}</button
			>
		{/each}
	</div>
</div>
