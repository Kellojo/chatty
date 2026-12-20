// The theme Chatty sends to pages from T3 Code's html_render (T3's host protocol), read from
// the app's own CSS variables. Shared by the chat's inline frames and the canvas's HTML items.
import { hostContextMessage } from '$lib/html-render.js';

// Chatty's tokens under the names T3 pages use (its `--accent` is a brand color).
const DIRECT = [
	'background',
	'foreground',
	'muted',
	'muted-foreground',
	'card',
	'card-foreground',
	'popover',
	'popover-foreground',
	'secondary',
	'secondary-foreground',
	'border',
	'input',
	'ring',
	'primary',
	'primary-foreground',
	'destructive',
	'success',
	'success-foreground',
	'info',
	'info-foreground',
	'chart-1',
	'chart-2',
	'chart-3',
	'chart-4',
	'chart-5',
	'radius'
];

function themeVariables(dark: boolean): Record<string, string> {
	const root = getComputedStyle(document.documentElement);
	const get = (name: string) => root.getPropertyValue(`--${name}`).trim();
	const vars: Record<string, string> = {};
	for (const name of DIRECT) {
		const value = get(name);
		if (value) vars[`--${name}`] = value;
	}
	const surface = (color: string) => `color-mix(in oklab, ${color} 14%, transparent)`;
	const primary = get('primary');
	const destructive = get('destructive');
	const warning = '#f59e0b';
	Object.assign(vars, {
		'--accent': primary,
		'--accent-foreground': get('primary-foreground'),
		'--accent-surface': surface(primary),
		'--accent-surface-foreground': get('foreground'),
		'--destructive-foreground': destructive,
		'--destructive-surface': surface(destructive),
		'--warning': warning,
		'--warning-foreground': dark ? '#fbbf24' : '#b45309',
		'--warning-surface': surface(warning),
		'--code-background': get('muted'),
		'--code-foreground': get('foreground'),
		'--chart-6': dark ? '#a3e635' : '#65a30d',
		'--font-sans': getComputedStyle(document.body).fontFamily,
		'--font-mono': get('font-mono') || 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace'
	});
	return vars;
}

/** The host-context message for the current theme. */
export function currentHostContext(dark: boolean) {
	return hostContextMessage(dark ? 'dark' : 'light', themeVariables(dark));
}
