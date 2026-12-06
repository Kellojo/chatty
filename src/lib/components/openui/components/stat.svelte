<script lang="ts">
	import type { OpenUIComponentProps } from '../context.js';
	import { TONE_TEXT, str, tone } from './values.js';

	let {
		props
	}: OpenUIComponentProps<{ label?: unknown; value?: unknown; delta?: unknown; tone?: unknown }> =
		$props();

	const fmt = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
	// Plain numbers, also when written as strings, get the locale's separators.
	const value = $derived(
		typeof props.value === 'number' && Number.isFinite(props.value)
			? fmt.format(props.value)
			: typeof props.value === 'string' && /^-?\d+(\.\d+)?$/.test(props.value.trim())
				? fmt.format(Number(props.value))
				: (str(props.value) ?? '—')
	);
	const delta = $derived(str(props.delta));
	// The delta's sign: drawn as an arrow (and said in words), since colour alone doesn't say it.
	const direction = $derived(
		delta?.trim().startsWith('-') || delta?.trim().startsWith('−')
			? 'down'
			: delta?.trim().startsWith('+')
				? 'up'
				: null
	);
	// A delta's sign suggests its colour unless a tone is given.
	const deltaTone = $derived(
		props.tone !== undefined
			? tone(props.tone)
			: direction === 'down'
				? 'danger'
				: direction === 'up'
					? 'success'
					: 'muted'
	);
</script>

<!-- Padded and rounded like a Card (its --card-pad when inside one), so a Stat's text lines up
     with a Card's beside or around it.
     A Row lets its Stats grow to share the line (two to a line on phones). The value shrinks
     with the tile (container units), so a long one wraps inside the padding instead of touching it. -->
<div
	class="@container flex min-w-0 flex-col gap-1 rounded-2xl bg-muted/50 p-(--stat-pad) [--stat-pad:var(--card-pad,--spacing(4))] in-data-openui-card:rounded-xl"
	data-openui-stat
>
	<span class="line-clamp-2 text-xs leading-4 font-medium wrap-break-word text-muted-foreground"
		>{str(props.label) ?? ''}</span
	>
	<span
		class="text-[length:clamp(1.125rem,0.5rem_+_9cqi,1.5rem)] leading-tight font-semibold tracking-tight wrap-break-word text-foreground tabular-nums"
		>{value}</span
	>
	{#if delta}
		<span
			class="flex items-center gap-1 text-xs leading-4 font-medium tabular-nums {TONE_TEXT[
				deltaTone
			]}"
		>
			{#if direction}
				<span aria-hidden="true" class="text-[0.625rem]">{direction === 'up' ? '▲' : '▼'}</span>
				<span class="sr-only">{direction === 'up' ? 'Increase:' : 'Decrease:'}</span>
			{/if}
			<span>{delta}</span>
		</span>
	{/if}
</div>
