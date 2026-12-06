<script lang="ts">
	import RenderNode from '../../render-node.svelte';
	import type { OpenUIComponentProps } from '../../context.js';
	import { GAP, num, str } from '../values.js';
	import { BG_RING, BG_TOKENS, RADIUS, contrastOn, cssColor, size, space } from './style.js';

	let {
		props
	}: OpenUIComponentProps<{
		children?: unknown;
		direction?: unknown;
		gap?: unknown;
		padding?: unknown;
		background?: unknown;
		radius?: unknown;
		border?: unknown;
		width?: unknown;
		height?: unknown;
		flex?: unknown;
		align?: unknown;
		justify?: unknown;
		wrap?: unknown;
	}> = $props();

	const ALIGN: Record<string, string> = {
		start: 'items-start',
		center: 'items-center',
		end: 'items-end',
		stretch: 'items-stretch'
	};
	const JUSTIFY: Record<string, string> = {
		start: 'justify-start',
		center: 'justify-center',
		end: 'justify-end',
		between: 'justify-between'
	};

	const row = $derived(props.direction === 'row');
	const align = $derived(str(props.align));
	// A numeric gap is in 4px steps; Col's `sm|md|lg` is understood too.
	const gapClass = $derived(
		num(props.gap) === undefined ? (GAP[str(props.gap) ?? 'md'] ?? GAP.md) : ''
	);
	const token = $derived(BG_TOKENS[str(props.background) ?? '']);
	const raw = $derived(token ? undefined : cssColor(props.background));
	// Text on a solid fill. The theme's text colors are re-pointed to it, so a
	// nested Title or Text (which ask for the theme's foreground) reads on the fill too.
	const onFill = $derived(
		raw
			? contrastOn(raw)
			: str(props.background) === 'primary'
				? 'var(--primary-foreground)'
				: undefined
	);
	const radiusValue = $derived(props.radius ?? undefined);
	const radiusClass = $derived(typeof radiusValue === 'string' ? (RADIUS[radiusValue] ?? '') : '');
	const flex = $derived(num(props.flex));
	const width = $derived(size(props.width));
</script>

<div
	data-openui-box
	class={[
		'box-border flex min-w-0',
		row ? 'flex-row' : 'flex-col',
		row && !align && 'items-center',
		align && ALIGN[align],
		JUSTIFY[str(props.justify) ?? ''],
		props.wrap === true && 'flex-wrap',
		gapClass,
		token,
		token && props.border !== true && BG_RING[str(props.background) ?? ''],
		radiusClass,
		radiusValue !== undefined && 'overflow-clip',
		props.border === true && 'border border-border/60',
		// Centred or end-aligned columns align their text with their items.
		!row && align === 'center' && 'text-center',
		!row && align === 'end' && 'text-end'
	]}
	style:gap={space(props.gap)}
	style:padding={space(props.padding)}
	style:background={raw}
	style:color={onFill}
	style:--foreground={onFill}
	style:--card-foreground={onFill}
	style:--muted-foreground={onFill && `color-mix(in oklab, ${onFill} 80%, transparent)`}
	style:border-radius={typeof radiusValue === 'number' ? size(radiusValue) : undefined}
	style:width
	style:max-width={width ? '100%' : undefined}
	style:height={size(props.height)}
	style:flex={flex !== undefined
		? `${Math.max(0, flex)} 1 0%`
		: typeof props.width === 'number'
			? '0 0 auto'
			: undefined}
>
	<RenderNode value={props.children} />
</div>
