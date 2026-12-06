<script lang="ts">
	import { getOpenUIRuntime, resolveField, type OpenUIComponentProps } from '../context.js';
	import FieldLabel from './field-label.svelte';
	import { num, str } from './values.js';

	let {
		props,
		node
	}: OpenUIComponentProps<{
		value?: unknown;
		min?: unknown;
		max?: unknown;
		step?: unknown;
		label?: unknown;
	}> = $props();

	const runtime = getOpenUIRuntime();
	const min = $derived(num(props.min) ?? 0);
	const max = $derived(Math.max(num(props.max) ?? 100, min));
	const step = $derived(num(props.step) ?? (max - min <= 1 ? 0.01 : 1));
	const field = $derived(resolveField<number | null>(runtime, node, props.value));
	const value = $derived(Math.min(max, Math.max(min, num(field.value) ?? min)));
	const fill = $derived(max > min ? ((value - min) / (max - min)) * 100 : 0);
	const fmt = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });

	const label = $derived(str(props.label));
	// A short unit at the end of the label, as in "Interest rate (%)" or "Distance (km)".
	const unit = $derived(label?.match(/\(([^()]{1,6})\)\s*$/)?.[1].trim());
	// A currency symbol goes where the reader's locale puts it: "€86" in English, "86 €" in German.
	const CURRENCIES: Record<string, string> = { '€': 'EUR', $: 'USD', '£': 'GBP', '¥': 'JPY' };
	const money = $derived(
		unit && CURRENCIES[unit]
			? new Intl.NumberFormat(undefined, {
					style: 'currency',
					currency: CURRENCIES[unit],
					currencyDisplay: 'narrowSymbol',
					minimumFractionDigits: 0,
					maximumFractionDigits: 2
				})
			: undefined
	);
	const valueText = $derived(
		money
			? money.format(value)
			: unit
				? `${fmt.format(value)}${unit === '%' ? '' : ' '}${unit}`
				: fmt.format(value)
	);
</script>

<FieldLabel {label} value={valueText}>
	{#snippet children(id)}
		<input
			{id}
			type="range"
			class="openui-slider h-5 w-full cursor-pointer appearance-none bg-transparent outline-none disabled:cursor-default disabled:opacity-60 pointer-coarse:h-6"
			style="--fill: {fill}%"
			{min}
			{max}
			{step}
			{value}
			disabled={runtime.streaming}
			aria-label={label ? undefined : 'Value'}
			aria-valuetext={valueText}
			oninput={(e) => field.set(Number(e.currentTarget.value))}
		/>
	{/snippet}
</FieldLabel>

<style>
	/* Filled track in the primary colour; a 20px thumb (24px on touch) ringed like the app's buttons on focus. */
	.openui-slider {
		--track: linear-gradient(
			to right,
			var(--primary) var(--fill),
			color-mix(in oklab, var(--foreground) 20%, transparent) var(--fill)
		);
		--thumb: 1.25rem;
	}
	@media (pointer: coarse) {
		.openui-slider {
			--thumb: 1.5rem;
		}
	}
	.openui-slider::-webkit-slider-runnable-track {
		height: 0.375rem;
		border-radius: 9999px;
		background: var(--track);
	}
	.openui-slider::-moz-range-track {
		height: 0.375rem;
		border-radius: 9999px;
		background: var(--track);
	}
	.openui-slider::-webkit-slider-thumb {
		appearance: none;
		width: var(--thumb);
		height: var(--thumb);
		margin-top: calc((0.375rem - var(--thumb)) / 2);
		border: 2px solid var(--primary);
		border-radius: 9999px;
		background: var(--background);
		box-shadow: 0 1px 2px rgb(0 0 0 / 0.15);
		transition: box-shadow 150ms;
	}
	.openui-slider::-moz-range-thumb {
		box-sizing: border-box;
		width: var(--thumb);
		height: var(--thumb);
		border: 2px solid var(--primary);
		border-radius: 9999px;
		background: var(--background);
		box-shadow: 0 1px 2px rgb(0 0 0 / 0.15);
		transition: box-shadow 150ms;
	}
	.openui-slider:focus-visible::-webkit-slider-thumb {
		box-shadow: 0 0 0 3px color-mix(in oklab, var(--ring) 30%, transparent);
	}
	.openui-slider:focus-visible::-moz-range-thumb {
		box-shadow: 0 0 0 3px color-mix(in oklab, var(--ring) 30%, transparent);
	}
</style>
