<script lang="ts">
	import CheckIcon from '@lucide/svelte/icons/check';
	import { getOpenUIRuntime, resolveField, type OpenUIComponentProps } from '../context.js';
	import { str } from './values.js';

	let { props, node }: OpenUIComponentProps<{ value?: unknown; label?: unknown }> = $props();

	const runtime = getOpenUIRuntime();
	const field = $derived(resolveField<boolean | null>(runtime, node, props.value));
	const label = $derived(str(props.label));
</script>

<!-- A native checkbox drawn like the app's controls; the whole row (button height) is the hit area.
     The negative margin eats into the column's gap, so a list of them sits at a ~36px pitch
     while each hit area stays full height. -->
<label
	class="-my-1.5 flex min-h-9 w-fit cursor-pointer items-center gap-2.5 text-sm text-foreground has-disabled:cursor-default pointer-coarse:-my-2 pointer-coarse:min-h-10"
>
	<span class="grid shrink-0 place-items-center">
		<input
			type="checkbox"
			class="peer col-start-1 row-start-1 size-4 cursor-pointer appearance-none rounded-[5px] border border-foreground/55 bg-background transition-[box-shadow,background-color,border-color] outline-none checked:border-primary checked:bg-primary hover:border-foreground/75 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30 disabled:cursor-default disabled:opacity-60 dark:bg-input/30 dark:checked:bg-primary"
			checked={field.value === true}
			aria-label={label ? undefined : 'Checkbox'}
			disabled={runtime.streaming}
			onchange={(e) => field.set(e.currentTarget.checked)}
		/>
		<CheckIcon
			aria-hidden="true"
			strokeWidth={3}
			class="pointer-events-none col-start-1 row-start-1 size-3 text-primary-foreground opacity-0 peer-checked:opacity-100"
		/>
	</span>
	{#if label}<span class="wrap-break-word">{label}</span>{/if}
</label>
