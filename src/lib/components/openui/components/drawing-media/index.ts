import type { Component } from 'svelte';
import type { OpenUIComponentProps } from '../../context.js';
import Svg from './svg.svelte';
import SvgShape from './svg-shape.svelte';
import HtmlView from './html-view.svelte';
import YouTube from './youtube.svelte';
import Image from './image.svelte';

// Each component gets loosely typed props: it reads what the model wrote defensively.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type OpenUIComponent = Component<OpenUIComponentProps<any>>;

/**
 * The Drawing and Media components (`$lib/openui/defs/drawing-media.ts`).
 * An Svg draws its shapes itself; a shape or G met anywhere else is drawn
 * standalone, in its own small drawing.
 */
export const drawingMediaRenderers: Record<string, OpenUIComponent> = {
	Svg,
	G: SvgShape,
	Circle: SvgShape,
	Ellipse: SvgShape,
	Rect: SvgShape,
	Line: SvgShape,
	Path: SvgShape,
	Polyline: SvgShape,
	Polygon: SvgShape,
	SvgText: SvgShape,
	HtmlView,
	YouTube,
	Image
};
