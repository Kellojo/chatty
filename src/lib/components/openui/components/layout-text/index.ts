import type { Component } from 'svelte';
import Box from './box.svelte';
import Carousel from './carousel.svelte';
import Popover from './popover.svelte';
import Spacer from './spacer.svelte';
import Label from './label.svelte';
import Markdown from './markdown.svelte';
import Quote from './quote.svelte';
import Code from './code.svelte';
import MathFormula from './math.svelte';
import Icon from './icon.svelte';

/**
 * The layout and text components (`$lib/openui/defs/layout-text.ts`) by name.
 * Loosely typed props, as in the registry: each reads what the model wrote defensively.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const layoutTextRenderers: Record<string, Component<any>> = {
	Box,
	Carousel,
	Popover,
	Spacer,
	Label,
	Markdown,
	Quote,
	Code,
	Math: MathFormula,
	Icon
};
