<script lang="ts">
	import * as Select from '$lib/components/ui/select/index.js';
	import { getOpenUIRuntime, resolveField, type OpenUIComponentProps } from '../context.js';
	import { FIELD } from './controls.js';
	import FieldLabel from './field-label.svelte';
	import { choices } from './inputs-play/options.js';
	import { str } from './values.js';

	let {
		props,
		node
	}: OpenUIComponentProps<{ value?: unknown; options?: unknown; label?: unknown }> = $props();

	const runtime = getOpenUIRuntime();
	// "Lisbon", or {value: "LIS", label: "Lisbon"} as RadioGroup takes them.
	const options = $derived(choices(props.options));
	const field = $derived(resolveField<string | null>(runtime, node, props.value));
	const value = $derived(str(field.value) ?? '');
	const selected = $derived(options.find((o) => o.value === value));
</script>

<FieldLabel label={str(props.label)}>
	{#snippet children(id)}
		<Select.Root
			type="single"
			{value}
			onValueChange={(v) => field.set(v)}
			disabled={runtime.streaming}
		>
			<Select.Trigger
				{id}
				class="min-w-40 {FIELD}"
				aria-label={str(props.label) ? undefined : 'Choose'}
			>
				<span
					data-slot="select-value"
					class={selected ? 'text-foreground' : 'text-muted-foreground'}
				>
					{selected?.label ?? 'Choose…'}
				</span>
			</Select.Trigger>
			<Select.Content>
				{#each options as option (option.value)}
					<Select.Item value={option.value} label={option.label}>{option.label}</Select.Item>
				{/each}
			</Select.Content>
		</Select.Root>
	{/snippet}
</FieldLabel>
