<script lang="ts">
	import { Textarea } from '$lib/components/ui/textarea/index.js';
	import { getOpenUIRuntime, resolveField, type OpenUIComponentProps } from '../../context.js';
	import { FIELD_AREA } from '../controls.js';
	import FieldLabel from '../field-label.svelte';
	import { num, str } from '../values.js';

	let {
		props,
		node
	}: OpenUIComponentProps<{
		value?: unknown;
		label?: unknown;
		placeholder?: unknown;
		rows?: unknown;
	}> = $props();

	const runtime = getOpenUIRuntime();
	const field = $derived(resolveField<string | null>(runtime, node, props.value));
	const rows = $derived(Math.min(20, Math.max(2, Math.round(num(props.rows) ?? 3))));
</script>

<FieldLabel label={str(props.label)}>
	{#snippet children(id)}
		<!-- Grows with its text from `rows` lines, up to twice that before it scrolls. -->
		<Textarea
			{id}
			class="min-h-0 w-full {FIELD_AREA}"
			style="min-height: calc({rows}lh + 1.5rem + 2px); max-height: calc({rows *
				2}lh + 1.5rem + 2px)"
			{rows}
			value={str(field.value) ?? ''}
			placeholder={str(props.placeholder)}
			disabled={runtime.streaming}
			aria-label={str(props.label) ? undefined : (str(props.placeholder) ?? 'Text')}
			oninput={(e) => field.set(e.currentTarget.value)}
		/>
	{/snippet}
</FieldLabel>
