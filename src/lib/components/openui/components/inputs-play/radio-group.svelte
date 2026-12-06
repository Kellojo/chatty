<script lang="ts">
	import { getOpenUIRuntime, resolveField, type OpenUIComponentProps } from '../../context.js';
	import { CHOICE_CHECKED } from '../controls.js';
	import { str } from '../values.js';
	import { choices } from './options.js';
	import { radioKeys } from './radio-keys.js';

	let {
		props,
		node
	}: OpenUIComponentProps<{
		value?: unknown;
		options?: unknown;
		label?: unknown;
		variant?: unknown;
	}> = $props();

	const runtime = getOpenUIRuntime();
	const options = $derived(choices(props.options));
	const field = $derived(resolveField<string | null>(runtime, node, props.value));
	const value = $derived(str(field.value) ?? '');
	const label = $derived(str(props.label));
	const variant = $derived(
		props.variant === 'pills' || props.variant === 'cards' ? props.variant : 'list'
	);
	// The checked option takes the tab stop; with none checked, the first does.
	const tabStop = $derived(options.some((o) => o.value === value) ? value : options[0]?.value);
	const id = $props.id();

	// Cards: two columns, or three for 3, 6 or 9 options, so none is left alone on a last row.
	const LAYOUT = $derived({
		list: 'flex flex-col gap-0.5',
		pills: 'flex flex-wrap gap-2',
		cards: `grid gap-2 ${options.length % 2 && options.length % 3 === 0 ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`
	});
	// One family: pills and cards take the same checked style as SegmentedControl, the list its dot.
	const OPTION = {
		list: 'flex items-start gap-2.5 rounded-xl px-2 py-1.5 -mx-2 hover:bg-muted/60',
		pills: `inline-flex h-9 items-center rounded-full border border-border px-3.5 font-medium hover:not-aria-checked:bg-muted/60 pointer-coarse:h-10 ${CHOICE_CHECKED}`,
		cards: `flex items-start gap-2.5 rounded-2xl border border-border bg-card p-3 shadow-xs hover:not-aria-checked:bg-muted/60 ${CHOICE_CHECKED}`
	};
</script>

<div class="flex min-w-0 flex-col gap-1.5">
	{#if label}<span id="{id}-label" class="text-sm font-medium text-foreground">{label}</span>{/if}
	<div
		role="radiogroup"
		tabindex="-1"
		aria-label={label ? undefined : 'Choose'}
		aria-labelledby={label ? `${id}-label` : undefined}
		data-variant={variant}
		class={LAYOUT[variant]}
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
				class="group min-w-0 text-left text-sm text-foreground transition-[color,box-shadow,background-color,border-color] outline-none focus-visible:ring-3 focus-visible:ring-ring/30 disabled:pointer-events-none disabled:opacity-60 {OPTION[
					variant
				]}"
				onclick={() => field.set(option.value)}
			>
				{#if variant !== 'pills'}
					<!-- The radio dot, ringed in the primary colour once checked. -->
					<span
						aria-hidden="true"
						class="mt-0.5 grid size-4 shrink-0 place-items-center rounded-full border border-foreground/55 bg-background group-hover:border-foreground/75 group-aria-checked:border-primary dark:bg-input/30"
					>
						<span class="size-2 rounded-full bg-primary opacity-0 group-aria-checked:opacity-100"
						></span>
					</span>
				{/if}
				<span class="flex min-w-0 flex-col gap-0.5 wrap-break-word">
					<span class={variant === 'cards' ? 'font-medium' : ''}>{option.label}</span>
					{#if option.description && variant !== 'pills'}
						<span class="text-xs leading-5 text-muted-foreground">{option.description}</span>
					{/if}
				</span>
			</button>
		{/each}
	</div>
</div>
