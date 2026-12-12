/**
 * Drawing (a small declarative SVG kit) and Media components. Schemas only:
 * the client renders them from `components/openui/components/drawing-media/`.
 * Prop names and order follow `@openuidev/intelligent-ui-library`, so programs
 * written for it mostly work here.
 */
import type { DefinedComponent } from '@openuidev/lang-core';
import { z } from 'zod';
import { def } from '../schema.js';

// ── Drawing ─────────────────────────────────────────────────────────────────

/** A theme token (fg, muted, primary, success, warning, danger, info, chart1-5, …) or a CSS colour. */
const color = z.string();

const paint = {
	fill: color.optional(),
	stroke: color.optional(),
	strokeWidth: z.number().optional(),
	opacity: z.number().optional()
};

const Circle = def(
	'Circle',
	'',
	z.object({ cx: z.number(), cy: z.number(), r: z.number(), ...paint })
);
const Ellipse = def(
	'Ellipse',
	'',
	z.object({ cx: z.number(), cy: z.number(), rx: z.number(), ry: z.number(), ...paint })
);
const Rect = def(
	'Rect',
	'rx rounds corners',
	z.object({
		x: z.number(),
		y: z.number(),
		width: z.number(),
		height: z.number(),
		...paint,
		rx: z.number().optional()
	})
);
const Line = def(
	'Line',
	'',
	z.object({
		x1: z.number(),
		y1: z.number(),
		x2: z.number(),
		y2: z.number(),
		stroke: color.optional(),
		strokeWidth: z.number().optional(),
		opacity: z.number().optional()
	})
);
const Path = def('Path', 'd: path data (M L C A Z…)', z.object({ d: z.string(), ...paint }));
const Polyline = def('Polyline', 'points "0,0 10,5"', z.object({ points: z.string(), ...paint }));
const Polygon = def(
	'Polygon',
	'closed; points "0,0 10,5"',
	z.object({ points: z.string(), ...paint })
);
const SvgText = def(
	'SvgText',
	'size in viewBox units (default ≈12px on screen); halo false: no outline',
	z.object({
		text: z.string(),
		x: z.number(),
		y: z.number(),
		size: z.number().optional(),
		fill: color.optional(),
		anchor: z.enum(['start', 'middle', 'end']).optional(),
		weight: z.enum(['normal', 'medium', 'semibold', 'bold']).optional(),
		halo: z.boolean().optional()
	})
);

const shape = z.union([
	Circle.ref,
	Ellipse.ref,
	Rect.ref,
	Line.ref,
	Path.ref,
	Polyline.ref,
	Polygon.ref,
	SvgText.ref
]);

const G = def(
	'G',
	'group; transform "translate(10 0) rotate(30 50 50)"',
	z.object({
		children: z.array(shape),
		transform: z.string().optional(),
		opacity: z.number().optional()
	})
);
const Svg = def(
	'Svg',
	'diagram; scales to width. Colours: fg, muted, primary, success, warning, danger, info, chart1-5 or CSS',
	z.object({
		children: z.array(z.union([shape, G.ref])),
		viewBox: z.string(),
		label: z.string().optional(),
		width: z.union([z.number(), z.string()]).optional(),
		height: z.union([z.number(), z.string()]).optional()
	})
);

// ── Media ───────────────────────────────────────────────────────────────────

const HtmlView = def(
	'HtmlView',
	'static HTML+CSS, sandboxed; no JS, no network',
	z.object({
		html: z.string(),
		height: z.number().optional(),
		title: z.string().optional()
	})
);
const YouTube = def(
	'YouTube',
	'video id or URL from the user or a tool, never invented',
	z.object({ video: z.string(), title: z.string().optional() })
);
/** Taught in the system prompt, so the core set lists it (`library.ts`); rendered with the media components. */
export const Image = def(
	'Image',
	'URL from the user or a tool, never invented, or a workspace file path; loads on click',
	z.object({
		src: z.string(),
		alt: z.string(),
		aspectRatio: z.number().optional(),
		radius: z.enum(['none', 'sm', 'md', 'lg', 'full']).optional(),
		fit: z.enum(['cover', 'contain']).optional()
	})
);

export const drawingMediaComponents: DefinedComponent[] = [
	Svg,
	G,
	Circle,
	Ellipse,
	Rect,
	Line,
	Path,
	Polyline,
	Polygon,
	SvgText,
	HtmlView,
	YouTube
];

export const drawingMediaGroups = [
	{
		name: 'Drawing',
		components: [
			'Svg',
			'G',
			'Circle',
			'Ellipse',
			'Rect',
			'Line',
			'Path',
			'Polyline',
			'Polygon',
			'SvgText'
		]
	},
	{ name: 'Media', components: ['HtmlView', 'YouTube'] }
];
