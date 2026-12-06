<script lang="ts">
	import { Input } from '$lib/components/ui/input/index.js';
	import { getOpenUIRuntime, resolveField, type OpenUIComponentProps } from '../context.js';
	import { FIELD } from './controls.js';
	import FieldLabel from './field-label.svelte';
	import { str } from './values.js';

	let {
		props,
		node
	}: OpenUIComponentProps<{
		value?: unknown;
		placeholder?: unknown;
		label?: unknown;
		type?: unknown;
	}> = $props();

	const runtime = getOpenUIRuntime();
	const field = $derived(resolveField<string | null>(runtime, node, props.value));
	// The keyboard and checks for a kind of text; anything else (a password included: the
	// value is shown in chat anyway) is plain text.
	const TYPES = ['email', 'number', 'url'] as const;
	const type = $derived(TYPES.find((t) => t === props.type) ?? 'text');
</script>

<FieldLabel label={str(props.label)}>
	{#snippet children(id)}
		<Input
			{id}
			{type}
			class={FIELD}
			value={str(field.value) ?? ''}
			placeholder={str(props.placeholder)}
			disabled={runtime.streaming}
			aria-label={str(props.label) ? undefined : (str(props.placeholder) ?? 'Text')}
			oninput={(e) => field.set(e.currentTarget.value)}
		/>
	{/snippet}
</FieldLabel>
