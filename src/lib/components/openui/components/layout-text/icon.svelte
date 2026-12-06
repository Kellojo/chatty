<script lang="ts">
	import type { OpenUIComponentProps } from '../../context.js';
	import { str } from '../values.js';
	import { iconName } from './icon-name.js';
	import { ICONS } from './icons.js';
	import { FG_TOKENS, cssColor } from './style.js';

	let { props }: OpenUIComponentProps<{ name?: unknown; size?: unknown; color?: unknown }> =
		$props();

	const SIZE: Record<string, string> = {
		sm: 'size-3.5',
		md: 'size-4.5',
		lg: 'size-6',
		xl: 'size-8'
	};

	const name = $derived(iconName(props.name));
	const Glyph = $derived(name ? ICONS[name] : null);
	const token = $derived(FG_TOKENS[str(props.color) ?? '']);
	const raw = $derived(token ? undefined : cssColor(props.color));
</script>

<!-- Decorative: whatever sits next to it says what it means. An unknown name draws nothing. -->
{#if Glyph}
	<Glyph
		data-openui-icon={name}
		class="inline-block shrink-0 align-[-0.125em] {SIZE[str(props.size) ?? 'md'] ??
			SIZE.md} {token ?? (raw ? '' : 'text-current')}"
		style={raw ? `color: ${raw}` : undefined}
		aria-hidden="true"
	/>
{/if}
