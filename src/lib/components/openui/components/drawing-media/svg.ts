/**
 * Sanitizers for the Svg drawing kit. Every attribute a shape gets is built
 * here from model-written props: numbers must be finite, strings must match a
 * strict pattern, and nothing can carry a URL, script or raw markup (the kit
 * has no href, no event attributes, no foreignObject, no raw SVG strings).
 */
import { getContext, setContext } from 'svelte';
import { num } from '../values.js';

/** The shapes an Svg or a G draws; anything else in an Svg renders after the drawing. */
export const SHAPES = new Set([
	'Circle',
	'Ellipse',
	'Rect',
	'Line',
	'Path',
	'Polyline',
	'Polygon',
	'SvgText'
]);
/** What an Svg draws: the shapes and groups of them. */
export const DRAWABLE = new Set([...SHAPES, 'G']);

/** The 0-100 grid a shape outside an Svg is drawn on. */
export const STANDALONE_VIEW_BOX = '0 0 100 100';

const MAX_LENGTH = 20_000;

/** Theme tokens a colour prop may name; they follow light and dark mode. */
const TOKENS: Record<string, string> = {
	fg: 'var(--foreground)',
	foreground: 'var(--foreground)',
	ink: 'var(--foreground)',
	muted: 'var(--muted-foreground)',
	faint: 'var(--border)',
	border: 'var(--border)',
	background: 'var(--background)',
	canvas: 'var(--background)',
	surface: 'var(--card)',
	card: 'var(--card)',
	primary: 'var(--primary)',
	info: 'var(--info)',
	success: 'var(--success)',
	warning: 'var(--warning)',
	danger: 'var(--destructive)',
	destructive: 'var(--destructive)',
	none: 'none',
	currentColor: 'currentColor',
	...Object.fromEntries(
		[1, 2, 3, 4, 5].flatMap((i) => [
			[`chart${i}`, `var(--chart-${i})`],
			[`chart-${i}`, `var(--chart-${i})`]
		])
	)
};

const HEX = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const NAMED = /^[a-z]{3,20}$/i;
/** rgb()/hsl()/oklch()… with plain numbers, percentages, `/` and `deg` only: no url(), no var(). */
const FUNCTIONAL =
	/^(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(\s*[-+\d.%\s,/]*(?:deg)?[-+\d.%\s,/]*\)$/i;

/** A safe CSS colour for a fill or stroke: a theme token, hex, named or functional colour. */
export function color(v: unknown): string | undefined {
	if (typeof v !== 'string') return undefined;
	const s = v.trim();
	if (Object.hasOwn(TOKENS, s)) return TOKENS[s];
	return HEX.test(s) || NAMED.test(s) || (s.length < 100 && FUNCTIONAL.test(s)) ? s : undefined;
}

export const opacity = (v: unknown): number | undefined => {
	const n = num(v);
	return n === undefined ? undefined : Math.min(1, Math.max(0, n));
};

const nonNegative = (v: unknown): number => Math.max(0, num(v) ?? 0);

export const MAX_STROKE_WIDTH = 50;

/** A stroke width between 0 and 50, or undefined when none is given. */
export const strokeWidth = (v: unknown): number | undefined => {
	const n = num(v);
	return n === undefined ? undefined : Math.min(MAX_STROKE_WIDTH, Math.max(0, n));
};

/** A string prop that matches `pattern` in full, else undefined. */
const matching = (v: unknown, pattern: RegExp): string | undefined =>
	typeof v === 'string' && v.length < MAX_LENGTH && pattern.test(v) ? v : undefined;

const POINTS = /^[\d\s,.eE+-]*$/;
/** Path data: commands and numbers only. */
export const PATH = /^[MmLlHhVvCcSsQqTtAaZz\d\s,.eE+-]*$/;
const ARITY: Record<string, number> = {
	m: 2,
	l: 2,
	t: 2,
	h: 1,
	v: 1,
	c: 6,
	s: 4,
	q: 4,
	a: 7,
	z: 0
};
const NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/i;
const FLAG = /^[01]/;

/**
 * Whether the last command has whole sets of arguments, so a `d` cut off
 * mid-stream draws nothing rather than logging a browser error. An arc's two
 * flags may be written without a separator, so they are read as single digits.
 */
function complete(d: string): boolean {
	const last = d.match(/[mlhvcsqtaz][^mlhvcsqtaz]*$/i)?.[0];
	if (!last) return d.trim() === '';
	const arity = ARITY[last[0].toLowerCase()];
	let rest = last.slice(1);
	let count = 0;
	for (;;) {
		rest = rest.replace(/^[\s,]+/, '');
		if (!rest) break;
		const slot = count % 7;
		const token = (arity === 7 && (slot === 3 || slot === 4) ? FLAG : NUMBER).exec(rest);
		if (!token) return false;
		rest = rest.slice(token[0].length);
		count++;
	}
	if (/[.eE+-]$/.test(last.trimEnd())) return false;
	return arity === 0 ? count === 0 : count > 0 && count % arity === 0;
}

/** Path data if it is only commands and numbers and ends complete, else undefined. */
export function pathData(v: unknown): string | undefined {
	const d = matching(v, PATH);
	return d !== undefined && /^\s*[Mm]/.test(d) && complete(d) ? d.trim() : undefined;
}

export const points = (v: unknown): string | undefined => matching(v, POINTS)?.trim();

const TRANSFORM_ARGS: Record<string, number[]> = {
	translate: [1, 2],
	rotate: [1, 3],
	scale: [1, 2],
	skewX: [1],
	skewY: [1],
	matrix: [6]
};

/** A transform list of known functions with the right number of numeric arguments. */
export function transform(v: unknown): string | undefined {
	if (typeof v !== 'string' || v.length > 500) return undefined;
	const parts = [...v.matchAll(/\s*([a-zA-Z]+)\(([^()]*)\)\s*/g)];
	if (!parts.length || parts.map((p) => p[0]).join('') !== v) return undefined;
	const valid = parts.every(([, name, args]) => {
		const numbers = args
			.trim()
			.split(/\s*,\s*|\s+/)
			.filter(Boolean);
		return (
			Object.hasOwn(TRANSFORM_ARGS, name) &&
			TRANSFORM_ARGS[name].includes(numbers.length) &&
			numbers.every((n) => Number.isFinite(Number(n)))
		);
	});
	return valid ? v.trim() : undefined;
}

const VIEW_BOX = /^\s*[-+]?[\d.]+(?:[\s,]+[-+]?[\d.]+){3}\s*$/;

/** The four numbers of a viewBox with a positive size, else the standalone grid. */
export function viewBox(v: unknown): string {
	if (typeof v === 'string' && v.length < 200 && VIEW_BOX.test(v)) {
		const [, , w, h] = v
			.trim()
			.split(/[\s,]+/)
			.map(Number);
		if ([w, h].every((n) => Number.isFinite(n) && n > 0)) return v.trim();
	}
	return STANDALONE_VIEW_BOX;
}

/** A px number or a CSS length (`50%`, `12rem`) for the drawing's box. */
export function length(v: unknown): string | undefined {
	if (typeof v === 'number' && Number.isFinite(v)) return `${Math.max(0, v)}px`;
	if (typeof v !== 'string') return undefined;
	const s = v.trim();
	if (/^\d+(\.\d+)?$/.test(s)) return `${s}px`;
	return /^\d+(\.\d+)?(px|%|em|rem|vh|vw)$|^auto$/.test(s) ? s : undefined;
}

export interface Paint {
	/** Colours go in `style` so theme tokens (CSS variables) resolve. */
	style: string;
	'stroke-width'?: number;
	opacity?: number;
	'stroke-linecap': 'round';
	'stroke-linejoin': 'round';
}

/**
 * Fill and stroke of a shape. Filled shapes default to the text colour, and
 * with only a stroke they stay unfilled; stroked ones (Line, Polyline, Path)
 * are drawn in the text colour, 2 wide.
 */
export function paint(p: Record<string, unknown>, filled: boolean): Paint {
	const fill =
		p.fill !== undefined
			? (color(p.fill) ?? 'none')
			: filled && p.stroke === undefined
				? 'currentColor'
				: 'none';
	const stroke =
		p.stroke !== undefined ? (color(p.stroke) ?? 'none') : filled ? 'none' : 'currentColor';
	return {
		style: `fill: ${fill}; stroke: ${stroke}`,
		'stroke-width': strokeWidth(p.strokeWidth) ?? (filled ? undefined : 2),
		opacity: opacity(p.opacity),
		'stroke-linecap': 'round',
		'stroke-linejoin': 'round'
	};
}

/** The element and attributes of one shape, or null for a name that isn't one. */
export function shapeAttributes(
	type: string,
	p: Record<string, unknown>
): Record<string, string | number | undefined> | null {
	switch (type) {
		case 'Circle':
			return { cx: num(p.cx), cy: num(p.cy), r: nonNegative(p.r), ...paint(p, true) };
		case 'Ellipse':
			return {
				cx: num(p.cx),
				cy: num(p.cy),
				rx: nonNegative(p.rx),
				ry: nonNegative(p.ry),
				...paint(p, true)
			};
		case 'Rect':
			return {
				x: num(p.x),
				y: num(p.y),
				width: nonNegative(p.width),
				height: nonNegative(p.height),
				rx: num(p.rx) === undefined ? undefined : nonNegative(p.rx),
				...paint(p, true)
			};
		case 'Line':
			return {
				x1: num(p.x1),
				y1: num(p.y1),
				x2: num(p.x2),
				y2: num(p.y2),
				...paint({ ...p, fill: undefined }, false)
			};
		case 'Path':
			return { d: pathData(p.d), ...paint(p, p.fill !== undefined) };
		case 'Polyline':
			return { points: points(p.points), ...paint(p, p.fill !== undefined) };
		case 'Polygon':
			return { points: points(p.points), ...paint(p, true) };
		default:
			return null;
	}
}

const WEIGHT: Record<string, number> = { normal: 400, medium: 500, semibold: 600, bold: 700 };

/** On-screen size of a label without a `size`, in CSS px. */
export const DEFAULT_TEXT_PX = 12.5;
/** Width of the halo drawn behind a label, in CSS px (half of it shows). */
const HALO_PX = 3;
/** A large label's halo grows with it, as a share of its font size. */
const HALO_PER_EM = 0.22;
/** Label colours meant for the page background, which a page-coloured halo suits. */
const INK = new Set(['currentColor', TOKENS.fg, TOKENS.muted]);

/**
 * A label's attributes. `unitsPerPx` is how many viewBox units one screen
 * pixel spans, so a label without a `size` reads at ~12.5px whatever the
 * viewBox; an explicit `size` stays in viewBox units. Text in the page's
 * ink (no fill, fg or muted) gets a halo in the page colour, so lines and
 * gridlines crossing it don't cut through; coloured text is taken to sit on a
 * background of its own (white on a bar), where a page-coloured outline would
 * only muddy it, so it gets one only with `halo: true`. `halo: false` drops it.
 */
export function textAttributes(p: Record<string, unknown>, unitsPerPx = 1) {
	const anchor = typeof p.anchor === 'string' && ['start', 'middle', 'end'].includes(p.anchor);
	const units = Number.isFinite(unitsPerPx) && unitsPerPx > 0 ? unitsPerPx : 1;
	const round = (n: number) => Math.round(n * 1000) / 1000;
	const fill = color(p.fill);
	const halo = typeof p.halo === 'boolean' ? p.halo : !fill || INK.has(fill);
	const size = num(p.size) !== undefined ? nonNegative(p.size) : round(DEFAULT_TEXT_PX * units);
	return {
		x: num(p.x),
		y: num(p.y),
		'font-size': size,
		'text-anchor': anchor ? (p.anchor as string) : 'start',
		'font-weight':
			typeof p.weight === 'string' && Object.hasOwn(WEIGHT, p.weight) ? WEIGHT[p.weight] : 400,
		'stroke-width': halo ? round(Math.max(HALO_PX * units, size * HALO_PER_EM)) : undefined,
		'stroke-linejoin': halo ? ('round' as const) : undefined,
		style: halo
			? `fill: ${fill ?? 'currentColor'}; stroke: var(--background); paint-order: stroke`
			: `fill: ${fill ?? 'currentColor'}`
	};
}

/** How the drawing maps to the screen, shared with its labels through context. */
export interface SvgScale {
	/** ViewBox units per CSS pixel. */
	readonly unitsPerPx: number;
}

const SCALE = Symbol('openui-svg-scale');
export const setSvgScale = (scale: SvgScale): SvgScale => setContext(SCALE, scale);
export const getSvgScale = (): SvgScale =>
	getContext<SvgScale | undefined>(SCALE) ?? { unitsPerPx: 1 };

/** The width and height of a (sanitized) viewBox. */
export function viewBoxSize(box: string): { width: number; height: number } {
	const [, , width, height] = box.split(/[\s,]+/).map(Number);
	return { width, height };
}

/** Tallest a drawing without a width or height gets by default, in px. */
const MAX_DEFAULT_HEIGHT = 520;

/**
 * The cap on a drawing's width when the model gave none: about 1.5px per unit,
 * at least 280px for ordinary diagrams, but a small icon-sized viewBox (24×24)
 * only grows 4× and a tall one stops at ~520px high.
 */
export function defaultMaxWidth(box: string): number {
	const { width, height } = viewBoxSize(box);
	const byWidth = Math.max(width * 1.5, Math.min(280, width * 4));
	return Math.round(Math.min(byWidth, (MAX_DEFAULT_HEIGHT * width) / height));
}
