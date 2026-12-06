<svelte:options namespace="svg" />

<script lang="ts">
	import { isElementNode } from '@openuidev/lang-core';
	import SvgNode from './svg-node.svelte';
	import { getSvgScale, opacity, shapeAttributes, textAttributes, transform } from './svg.js';
	import { str } from '../values.js';

	/**
	 * Draws an evaluated value inside an `<svg>`: a shape, a group or a list of
	 * them. Only the kit's own elements are ever created, each from sanitized
	 * attributes; anything else draws nothing.
	 */
	let { value }: { value: unknown } = $props();

	const scale = getSvgScale();
	const node = $derived(isElementNode(value) ? value : null);
	const shapeProps = $derived((node?.props ?? {}) as Record<string, unknown>);
	const attrs = $derived(node ? shapeAttributes(node.typeName, shapeProps) : null);
</script>

{#if Array.isArray(value)}
	{#each value as item, i (i)}
		<SvgNode value={item} />
	{/each}
{:else if node?.typeName === 'G'}
	<g transform={transform(shapeProps.transform)} opacity={opacity(shapeProps.opacity)}>
		<SvgNode value={shapeProps.children} />
	</g>
{:else if node?.typeName === 'SvgText'}
	<text {...textAttributes(shapeProps, scale.unitsPerPx)} font-family="inherit"
		>{str(shapeProps.text) ?? ''}</text
	>
{:else if attrs && node}
	{#if node.typeName === 'Circle'}
		<circle {...attrs} />
	{:else if node.typeName === 'Ellipse'}
		<ellipse {...attrs} />
	{:else if node.typeName === 'Rect'}
		<rect {...attrs} />
	{:else if node.typeName === 'Line'}
		<line {...attrs} />
	{:else if node.typeName === 'Path'}
		<path {...attrs} />
	{:else if node.typeName === 'Polyline'}
		<polyline {...attrs} />
	{:else if node.typeName === 'Polygon'}
		<polygon {...attrs} />
	{/if}
{/if}
