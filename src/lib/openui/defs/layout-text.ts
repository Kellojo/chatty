/**
 * Layout and text components: free-form boxes, carousels, popovers, and
 * richer text (markdown, quotes, code, math, icons). Schemas only; the client
 * renders them with `components/openui/components/layout-text/`.
 *
 * Prop names and order follow `@openuidev/intelligent-ui-library`, so programs
 * written for it mostly work here too.
 */
import type { DefinedComponent } from '@openuidev/lang-core';
import { z } from 'zod';
import { child, children, def } from '../schema.js';

/**
 * The icons `Icon` draws (lucide names). A short, statically imported set:
 * the whole icon set would bloat the bundle. Unknown names draw nothing.
 */
export const ICON_NAMES = [
	'info',
	'circle-alert',
	'triangle-alert',
	'circle-check',
	'circle-x',
	'check',
	'x',
	'plus',
	'star',
	'heart',
	'thumbs-up',
	'bell',
	'calendar',
	'clock',
	'map-pin',
	'globe',
	'house',
	'user',
	'users',
	'mail',
	'phone',
	'message-circle',
	'search',
	'settings',
	'lock',
	'link',
	'download',
	'file-text',
	'image',
	'camera',
	'music',
	'sun',
	'moon',
	'cloud',
	'cloud-rain',
	'snowflake',
	'thermometer',
	'wind',
	'zap',
	'flame',
	'droplet',
	'leaf',
	'car',
	'plane',
	'train-front',
	'bike',
	'utensils',
	'coffee',
	'shopping-cart',
	'credit-card',
	'wallet',
	'gift',
	'trophy',
	'target',
	'trending-up',
	'trending-down',
	'chart-column',
	'lightbulb',
	'book-open',
	'briefcase',
	'code',
	'sparkles',
	'flag',
	'tag',
	'arrow-right',
	'pencil',
	'trash',
	'dumbbell'
] as const;

export type IconName = (typeof ICON_NAMES)[number];

/** A px number or a CSS length such as "50%". */
const length = z.union([z.number(), z.string()]);
const radius = z.union([z.enum(['sm', 'md', 'lg', 'xl', 'full']), z.number()]);
/** A component, a list of them, or plain text. */
const slot = z.union([z.string(), z.array(child)]);

// ── Layout ──────────────────────────────────────────────────────────────────

const Box = def(
	'Box',
	'flex container, col by default; gap/padding in 4px steps; background: muted|card|primary|accent|success|warning|danger|info or a CSS color',
	z.object({
		children: children.optional(),
		direction: z.enum(['row', 'col']).optional(),
		gap: z.number().optional(),
		padding: z.number().optional(),
		background: z.string().optional(),
		radius: radius.optional(),
		border: z.boolean().optional(),
		width: length.optional(),
		height: length.optional(),
		flex: z.number().optional(),
		align: z.enum(['start', 'center', 'end', 'stretch']).optional(),
		justify: z.enum(['start', 'center', 'end', 'between']).optional(),
		wrap: z.boolean().optional()
	})
);
const Carousel = def(
	'Carousel',
	'horizontal snap-scrolling row; each child itemWidth px wide (default 240)',
	z.object({ children, itemWidth: z.number().optional(), gap: z.number().optional() })
);
const Popover = def(
	'Popover',
	'click trigger (text or Icon, never a Button) to show content',
	z.object({ trigger: slot, content: slot })
);
const Spacer = def('Spacer', 'fills free space in a Row', z.object({}));

// ── Content ─────────────────────────────────────────────────────────────────

const Label = def('Label', 'field or group label', z.object({ text: z.string() }));
const Markdown = def('Markdown', 'prose: headings, lists, tables', z.object({ text: z.string() }));
const Quote = def(
	'Quote',
	'quotation or callout',
	z.object({ text: z.string(), cite: z.string().optional() })
);
const Code = def(
	'Code',
	'code block',
	z.object({ code: z.string(), language: z.string().optional() })
);
const MathFormula = def(
	'Math',
	'LaTeX formula',
	z.object({ tex: z.string(), inline: z.boolean().optional() })
);
const Icon = def(
	'Icon',
	'lucide name, e.g. "map-pin"; color: Tone|primary|info',
	z.object({
		name: z.string(),
		size: z.enum(['sm', 'md', 'lg', 'xl']).optional(),
		color: z.string().optional()
	})
);

export const layoutTextComponents: DefinedComponent[] = [
	Box,
	Carousel,
	Popover,
	Spacer,
	Label,
	Markdown,
	Quote,
	Code,
	MathFormula,
	Icon
];

export const layoutTextGroups = [
	{ name: 'Layout', components: ['Box', 'Carousel', 'Popover', 'Spacer'] },
	{ name: 'Content', components: ['Label', 'Markdown', 'Quote', 'Code', 'Math', 'Icon'] }
];
