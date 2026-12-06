/** Defensive readers for model-written props: a wrong type reads as absent. */

export const str = (v: unknown): string | undefined =>
	typeof v === 'string' ? v : typeof v === 'number' && Number.isFinite(v) ? String(v) : undefined;

export const num = (v: unknown): number | undefined =>
	typeof v === 'number' && Number.isFinite(v) ? v : undefined;

export const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

export type Tone = 'default' | 'muted' | 'success' | 'warning' | 'danger';

/**
 * Text colour per tone, readable (4.5:1) on the card surface in both themes:
 * the theme's status `-foreground` tokens are the darker text shades in light.
 */
export const TONE_TEXT: Record<Tone, string> = {
	default: 'text-foreground',
	muted: 'text-muted-foreground',
	success: 'text-success-foreground',
	warning: 'text-warning-foreground',
	danger: 'text-destructive'
};

/** Soft pill colours per tone. */
export const TONE_PILL: Record<Tone, string> = {
	default: 'bg-secondary text-secondary-foreground',
	// Outlined, so a muted pill (Archived) reads apart from the filled default one (Draft).
	muted: 'bg-transparent text-muted-foreground ring-1 ring-border ring-inset',
	success: 'bg-success/12 text-success-foreground dark:bg-success/15',
	warning: 'bg-warning/12 text-warning-foreground dark:bg-warning/15',
	danger: 'bg-destructive/10 text-destructive dark:bg-destructive/20'
};

export function tone(v: unknown, fallback: Tone = 'default'): Tone {
	return typeof v === 'string' && v in TONE_TEXT ? (v as Tone) : fallback;
}

export const GAP: Record<string, string> = { sm: 'gap-2', md: 'gap-3', lg: 'gap-5' };

/** The props a legacy fence widget's JSON payload is built from, without absent ones. */
export function payload(props: Record<string, unknown>, keys: string[]): string {
	const out: Record<string, unknown> = {};
	for (const key of keys)
		if (props[key] !== undefined && props[key] !== null) out[key] = props[key];
	return JSON.stringify(out);
}
