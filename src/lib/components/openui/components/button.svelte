<script lang="ts">
	import { Button } from '$lib/components/ui/button/index.js';
	import { getOpenUIRuntime, type OpenUIComponentProps } from '../context.js';
	import { BUTTON, GHOST, OUTLINE } from './controls.js';
	import { str } from './values.js';

	let { props }: OpenUIComponentProps<{ label?: unknown; action?: unknown; variant?: unknown }> =
		$props();

	const runtime = getOpenUIRuntime();
	// The app's own button variants, by weight: default (filled) > secondary (soft) > outline > ghost.
	// A bare Button (it sends its label as a reply) looks like any other: its variant alone decides.
	const VARIANTS = ['default', 'secondary', 'outline', 'ghost'] as const;
	const variant = $derived(VARIANTS.find((v) => v === props.variant) ?? 'default');
	// Never an empty pill.
	const label = $derived(str(props.label)?.trim() || 'OK');
</script>

<!-- type="button": inside a Form it runs its own action, never the Form's submit. -->
<Button
	type="button"
	class="{BUTTON} {variant === 'outline' ? OUTLINE : variant === 'ghost' ? GHOST : ''}"
	{variant}
	data-variant={variant}
	disabled={runtime.streaming}
	onclick={() => runtime.runAction(props.action, label)}>{label}</Button
>
