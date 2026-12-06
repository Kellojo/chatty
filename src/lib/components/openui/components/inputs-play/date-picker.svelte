<script lang="ts">
	import { Input } from '$lib/components/ui/input/index.js';
	import { getOpenUIRuntime, resolveField, type OpenUIComponentProps } from '../../context.js';
	import { FIELD } from '../controls.js';
	import FieldLabel from '../field-label.svelte';
	import { str } from '../values.js';
	import { isoDate, outOfRange } from './dates.js';

	let {
		props,
		node
	}: OpenUIComponentProps<{ value?: unknown; label?: unknown; min?: unknown; max?: unknown }> =
		$props();

	const runtime = getOpenUIRuntime();
	const field = $derived(resolveField<string | null>(runtime, node, props.value));
	const min = $derived(isoDate(props.min));
	const max = $derived(isoDate(props.max));
	const label = $derived(str(props.label));
	/** Why the date just entered wasn't taken; the field keeps its last good value. */
	let problem = $state<string>();
	const errorId = $props.id();
	// The browser's calendar icon, quieter and sized like the Select chevron; color-scheme turns it light in dark mode.
	const DATE =
		'min-w-36 scheme-light dark:scheme-dark [&::-webkit-calendar-picker-indicator]:size-4 [&::-webkit-calendar-picker-indicator]:cursor-pointer [&::-webkit-calendar-picker-indicator]:opacity-50 [&::-webkit-calendar-picker-indicator]:hover:opacity-80';

	function oninput(e: Event & { currentTarget: HTMLInputElement }) {
		const text = e.currentTarget.value;
		// The browser reports an incomplete or impossible date as empty.
		if (!text) {
			problem = undefined;
			field.set('');
			return;
		}
		problem = outOfRange(text, min, max);
		if (!problem) field.set(text);
	}
</script>

<!-- The browser's own date field and picker: localized, keyboard and screen reader friendly. -->
<FieldLabel {label}>
	{#snippet children(id)}
		<Input
			{id}
			type="date"
			class="{FIELD} {DATE} {isoDate(field.value) ? '' : 'text-muted-foreground'}"
			value={isoDate(field.value) ?? ''}
			{min}
			{max}
			disabled={runtime.streaming}
			aria-label={label ? undefined : 'Date'}
			aria-invalid={problem ? true : undefined}
			aria-describedby={problem ? errorId : undefined}
			{oninput}
		/>
		{#if problem}
			<p id={errorId} class="text-xs text-destructive" role="alert">{problem}</p>
		{/if}
	{/snippet}
</FieldLabel>
