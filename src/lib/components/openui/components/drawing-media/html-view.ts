/**
 * The document an HtmlView frame shows: model-written HTML, cleaned, under a
 * CSP that allows no network at all and no script but the frame's own height
 * reporter. The frame is sandboxed without `allow-same-origin` (an opaque
 * origin: no access to the app's cookies, storage or DOM).
 *
 * Model scripts are not run: a script could navigate the frame to a URL
 * carrying chat data without a click, which no CSP stops. So HtmlView is for
 * static HTML and CSS; links go through the app's link-safety dialog.
 */

import interLatin from '@fontsource-variable/inter/files/inter-latin-wght-normal.woff2?url';

export const HTML_VIEW_MESSAGE = 'openui-html-view';
export const HTML_VIEW_MIN_HEIGHT = 40;
export const HTML_VIEW_MAX_HEIGHT = 2000;

/** The height a view without a fixed one starts at, until its content reports. */
export const HTML_VIEW_INITIAL_HEIGHT = 96;

export function clampHtmlViewHeight(h: number): number {
	return Math.min(HTML_VIEW_MAX_HEIGHT, Math.max(HTML_VIEW_MIN_HEIGHT, Math.ceil(h)));
}

/**
 * The last height each HTML reported, so a view that remounts (a reply
 * re-rendered, a chat reopened) starts at its size instead of jumping to it.
 */
const heights = new Map<string, number>();
const MAX_REMEMBERED = 200;

export const rememberedHeight = (html: string): number | undefined => heights.get(html);

export function rememberHeight(html: string, height: number): void {
	heights.delete(html);
	heights.set(html, height);
	if (heights.size > MAX_REMEMBERED) heights.delete(heights.keys().next().value!);
}

export const htmlViewCsp = (nonce: string): string =>
	[
		"default-src 'none'",
		`script-src 'nonce-${nonce}'`,
		"style-src 'unsafe-inline'",
		'img-src data:',
		'font-src data:',
		'media-src data:',
		"frame-src 'none'",
		"form-action 'none'",
		"base-uri 'none'"
	].join('; ');

/** Elements dropped with their content: scripts, frames, plugins, and what changes the document's base, policy or location. */
const DROPPED = [
	'script',
	'noscript',
	'iframe',
	'frame',
	'frameset',
	'object',
	'embed',
	'applet',
	'portal',
	'fencedframe',
	'base',
	'link',
	'meta',
	'template',
	'foreignObject'
];

/** Attributes that run code, load or ping something, or nest another document. */
const DROPPED_ATTRIBUTE = /^(?:on|formaction$|action$|ping$|srcdoc$|http-equiv$|nonce$)/i;
const SCRIPT_URL = /^\s*(?:javascript|vbscript):/i;

/**
 * The model's HTML cleaned in an inert document (nothing in it loads or runs)
 * and serialized again, which also closes any tag left open: what goes into
 * the frame is the `<style>`s and body of what parsed.
 */
export function sanitizeHtml(html: string): string {
	const doc = new DOMParser().parseFromString(html, 'text/html');
	for (const el of doc.querySelectorAll(DROPPED.join(','))) el.remove();
	for (const el of doc.querySelectorAll('*')) {
		for (const attr of [...el.attributes]) {
			const name = attr.name;
			if (DROPPED_ATTRIBUTE.test(name) || SCRIPT_URL.test(attr.value)) el.removeAttribute(name);
		}
	}
	const styles = [...doc.head.querySelectorAll('style')].map((s) => s.outerHTML).join('');
	return styles + doc.body.innerHTML;
}

/**
 * Reports the content height to the app and hands link clicks to it (they
 * open through the link-safety dialog, never inside the frame).
 */
const REPORTER = `(function(){var T=${JSON.stringify(HTML_VIEW_MESSAGE)},last=-1;function send(){var h=Math.ceil(document.documentElement.getBoundingClientRect().height);if(h!==last){last=h;parent.postMessage({type:T,height:h},"*")}}new ResizeObserver(send).observe(document.documentElement);addEventListener("load",send);document.addEventListener("click",function(e){var a=e.target&&e.target.closest?e.target.closest("a[href]"):null;if(!a)return;var href=a.getAttribute("href")||"";if(href.charAt(0)==="#")return;e.preventDefault();parent.postMessage({type:T,open:a.href},"*")},true)})()`;

export interface HtmlViewTheme {
	scheme: 'light' | 'dark';
	/** CSS custom properties (`--foreground` …) from the app's theme. */
	variables: Record<string, string>;
	/** The app's sans font (Inter, latin) as a data URL, from `loadFrameFont`. */
	font?: string | null;
}

let framefont: Promise<string | null> | null = null;

/**
 * The app's sans font as a data URL, fetched once. The frame can't load it from
 * the app (an opaque origin under a data-only font CSP), so it is embedded;
 * without it, `'Inter Variable'` falls back to the browser's default sans.
 */
export function loadFrameFont(): Promise<string | null> {
	framefont ??= fetch(interLatin)
		.then((res) => (res.ok ? res.blob() : null))
		.then(
			(blob) =>
				blob &&
				new Promise<string | null>((resolve) => {
					const reader = new FileReader();
					reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
					reader.onerror = () => resolve(null);
					reader.readAsDataURL(blob);
				})
		)
		.catch(() => null);
	return framefont;
}

const FONT_DATA_URL = /^data:[\w/.+-]*;base64,[A-Za-z0-9+/=]+$/;

/** The app tokens the frame gets, so the HTML can use `var(--primary)` and friends. */
export const THEME_TOKENS = [
	'background',
	'foreground',
	'card',
	'card-foreground',
	'muted',
	'muted-foreground',
	'secondary',
	'secondary-foreground',
	'border',
	'primary',
	'primary-foreground',
	'destructive',
	'info',
	'success',
	'warning',
	'chart-1',
	'chart-2',
	'chart-3',
	'chart-4',
	'chart-5',
	'radius'
];

/** The app's theme as the frame's CSS variables. */
export function readTheme(dark: boolean): HtmlViewTheme {
	const root = getComputedStyle(document.documentElement);
	const variables: Record<string, string> = {};
	for (const name of THEME_TOKENS) {
		const value = root.getPropertyValue(`--${name}`).trim();
		if (value) variables[`--${name}`] = value;
	}
	variables['--font-sans'] = getComputedStyle(document.body).fontFamily;
	return { scheme: dark ? 'dark' : 'light', variables };
}

/** A value safe inside the frame's `<style>`: no way out of the declaration or the element. */
const cssValue = (v: string) => v.replace(/[<>{};\\]/g, '');

export function htmlViewDocument(html: string, theme: HtmlViewTheme, nonce: string): string {
	const vars = Object.entries(theme.variables)
		.filter(([name]) => /^--[\w-]+$/.test(name))
		.map(([name, value]) => `${name}:${cssValue(value)}`)
		.join(';');
	const font =
		theme.font && FONT_DATA_URL.test(theme.font)
			? `@font-face{font-family:'Inter Variable';font-style:normal;font-weight:100 900;src:url(${theme.font}) format('woff2')}`
			: '';
	return [
		'<!doctype html><html><head><meta charset="utf-8">',
		`<meta http-equiv="Content-Security-Policy" content="${htmlViewCsp(nonce)}">`,
		`<meta name="color-scheme" content="${theme.scheme}">`,
		'<meta name="viewport" content="width=device-width,initial-scale=1">',
		`<style>${font}:root{${vars};color-scheme:${theme.scheme}}`,
		'html,body{margin:0;background:transparent}',
		// Inset from the frame's border; the reported height includes it.
		'body{padding:12px;color:var(--foreground);font:14px/1.5 var(--font-sans,system-ui,sans-serif);overflow-wrap:break-word}',
		'a{color:var(--primary);text-decoration:underline}img,svg,video{max-width:100%;height:auto}',
		'table{border-collapse:collapse}td,th{border-bottom:1px solid var(--border);padding:8px 10px;text-align:left}</style>',
		`<script nonce="${nonce}">${REPORTER}</script>`,
		`</head><body>${sanitizeHtml(html)}</body></html>`
	].join('');
}

/**
 * The nonce the frame's own script carries. A srcdoc frame inherits the app's
 * CSP, which allows inline scripts by the page's nonce only, so the reporter
 * reuses it; without one (no CSP, as in tests), any fresh value works. The
 * model never sees it, so its HTML can't carry a script that runs.
 */
export function frameNonce(): string {
	const existing = document.querySelector<HTMLScriptElement>('script[nonce]')?.nonce;
	if (existing && /^[\w+/=-]+$/.test(existing)) return existing;
	const bytes = crypto.getRandomValues(new Uint8Array(16));
	return btoa(String.fromCharCode(...bytes)).replace(/[^\w]/g, '');
}
