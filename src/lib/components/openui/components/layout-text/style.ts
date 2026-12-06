/** Model-written style props (colors, lengths, radii) read into safe classes and CSS values. */
import { TONE_TEXT, num } from '../values.js';

/** Background tokens: the app's surfaces, and soft tints for the status ones. */
export const BG_TOKENS: Record<string, string> = {
	muted: 'bg-muted text-foreground',
	card: 'bg-card text-card-foreground',
	primary: 'bg-primary text-primary-foreground',
	accent: 'bg-accent text-accent-foreground',
	success: 'bg-success/12 text-foreground dark:bg-success/15',
	warning: 'bg-warning/12 text-foreground dark:bg-warning/15',
	danger: 'bg-destructive/10 text-foreground dark:bg-destructive/20',
	info: 'bg-info/10 text-foreground dark:bg-info/15'
};

/**
 * A hairline inside the soft fills: muted, accent and the status tints sit close to the
 * surface around them, so the edge keeps the tile readable as a tile.
 */
export const BG_RING: Record<string, string> = {
	muted: 'ring-1 ring-foreground/6 ring-inset',
	accent: 'ring-1 ring-foreground/6 ring-inset',
	success: 'ring-1 ring-success/20 ring-inset',
	warning: 'ring-1 ring-warning/25 ring-inset',
	danger: 'ring-1 ring-destructive/20 ring-inset',
	info: 'ring-1 ring-info/30 ring-inset'
};

/**
 * Icon color tokens: the tones, plus primary and info. A glyph needs 3:1, not text's 4.5:1,
 * so warning is the theme's own orange (as in the warning tints) rather than the darker,
 * brownish shade warning text takes.
 */
export const FG_TOKENS: Record<string, string> = {
	...TONE_TEXT,
	warning: 'text-warning',
	primary: 'text-primary',
	info: 'text-info-foreground'
};

// A hex, a functional color with plain numbers, or a named color. Nothing that
// can load a resource (`url(…)`) or reach outside the value (`;`, `var(…)`).
const CSS_COLOR =
	/^(#[\da-f]{3,8}|(?:rgba?|hsla?|oklch|oklab|lab|lch)\(\s*[\d\s.,%/+-]+\)|[a-z]{3,24})$/i;

/** A raw CSS color the model wrote, or undefined. Tokens are not CSS colors here. */
export function cssColor(value: unknown): string | undefined {
	if (typeof value !== 'string') return undefined;
	const v = value.trim();
	return CSS_COLOR.test(v) ? v : undefined;
}

const DARK_TEXT = '#0d0d0d';
const LIGHT_TEXT = '#ffffff';

/** WCAG relative luminance of 0–255 sRGB channels. */
function luminance(rgb: number[]): number {
	const [r, g, b] = rgb.map((c) => {
		const v = Math.min(255, Math.max(0, c)) / 255;
		return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
	});
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * Readable text on a raw hex/rgb background: raw colors don't follow the
 * theme, so their text is set dark or light, whichever contrasts more
 * (white on a saturated blue such as #1d4ed8, dark on yellow).
 */
export function contrastOn(background: string): string | undefined {
	let rgb: number[] | null = null;
	const hex = /^#([\da-f]{3}|[\da-f]{6})$/i.exec(background);
	if (hex) {
		const h = hex[1].length === 3 ? hex[1].replace(/./g, '$&$&') : hex[1];
		rgb = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
	} else {
		const m = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/i.exec(background);
		if (m) rgb = [m[1], m[2], m[3]].map(Number);
	}
	if (!rgb) return undefined;
	const bg = luminance(rgb);
	const onLight = (1 + 0.05) / (bg + 0.05);
	const onDark = (bg + 0.05) / (luminance([13, 13, 13]) + 0.05);
	return onLight >= onDark ? LIGHT_TEXT : DARK_TEXT;
}

/** Spacing in 4px steps. */
export function space(value: unknown): string | undefined {
	const n = num(value);
	return n === undefined ? undefined : `${Math.max(0, n) * 4}px`;
}

/** A px number, a numeric string, or a CSS length with a plain unit. */
export function size(value: unknown): string | undefined {
	if (typeof value === 'number' && Number.isFinite(value)) return `${Math.max(0, value)}px`;
	if (typeof value !== 'string') return undefined;
	const v = value.trim();
	if (/^\d+(\.\d+)?$/.test(v)) return `${v}px`;
	return /^\d+(\.\d+)?(px|%|em|rem|vh|vw|svh|dvh)$|^auto$/.test(v) ? v : undefined;
}

export const RADIUS: Record<string, string> = {
	sm: 'rounded-md',
	md: 'rounded-lg',
	lg: 'rounded-xl',
	xl: 'rounded-2xl',
	full: 'rounded-full'
};
