<script lang="ts">
	import type { OpenUIComponentProps } from '../context.js';
	import { num, str } from './values.js';

	let { props }: OpenUIComponentProps<{ text?: unknown; level?: unknown }> = $props();

	// 24px tight, 20px, 16px: each level a clear step down. Markdown headings use the same scale.
	const SIZE = [
		'text-2xl leading-tight tracking-tight',
		'text-xl leading-snug tracking-tight',
		'text-base leading-6'
	];
	const level = $derived(Math.min(3, Math.max(1, Math.round(num(props.level) ?? 2))));
</script>

<svelte:element
	this={`h${level + 1}`}
	class="{SIZE[level - 1]} font-semibold text-pretty wrap-break-word text-foreground"
	>{str(props.text) ?? ''}</svelte:element
>
