<script lang="ts">
	import { Button } from '$lib/components/ui/button/index.js';
	import { getOpenUIRuntime, type OpenUIComponentProps } from '../../context.js';
	import { GHOST, OUTLINE } from '../controls.js';
	import { str } from '../values.js';
	import { iconFor } from './icons.js';

	let {
		props
	}: OpenUIComponentProps<{
		icon?: unknown;
		action?: unknown;
		label?: unknown;
		variant?: unknown;
	}> = $props();

	const runtime = getOpenUIRuntime();
	// outline (default), ghost and solid, as the reference library names them, on the app's variants.
	const VARIANTS = { outline: 'outline', ghost: 'ghost', solid: 'default' } as const;
	const variant = $derived(
		VARIANTS[(str(props.variant) ?? 'outline') as keyof typeof VARIANTS] ?? 'outline'
	);
	const Icon = $derived(iconFor(props.icon));
	// No label: the icon's name as words ("thumbs-up" → "Thumbs up").
	const label = $derived(str(props.label)?.trim() || spoken(str(props.icon)) || 'Button');

	function spoken(name: string | undefined): string | undefined {
		const words = name?.trim().replace(/[-_]+/g, ' ');
		return words ? words[0].toUpperCase() + words.slice(1) : undefined;
	}
</script>

<!-- Like a Button: without an action it sends its label as a reply. -->
<Button
	type="button"
	size="icon"
	{variant}
	class="rounded-full {variant === 'outline' ? OUTLINE : variant === 'ghost' ? GHOST : ''}"
	aria-label={label}
	title={label}
	disabled={runtime.streaming}
	onclick={() => runtime.runAction(props.action, label)}
>
	<Icon aria-hidden="true" />
</Button>
