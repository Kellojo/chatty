/**
 * Mermaid for diagrams the model wrote. A diagram renders with the reply, so anything it
 * loads from elsewhere is a zero-click way for a prompt injection to send chat data out in a
 * URL (see image-url.ts), and Mermaid's "strict" mode allows several: images in labels, image
 * nodes, CSS. Labels could even hold a form that posts to Chatty's own API.
 */
import type { MermaidConfig } from 'mermaid';
import { mermaid } from '@streamdown-svelte/mermaid';

/** Settings a diagram can't change (`%%{init}%%`, front matter), and which HTML labels keep. */
export const LOCKED_MERMAID_CONFIG = {
	secure: [
		'secure',
		'securityLevel',
		'startOnLoad',
		'maxTextSize',
		'suppressErrorRendering',
		'maxEdges',
		'themeCSS',
		'themeVariables',
		'fontFamily',
		'altFontFamily',
		'dompurifyConfig'
	],
	dompurifyConfig: {
		ALLOWED_TAGS: ['b', 'i', 'em', 'strong', 'br', 'code', 'p', 'span', 'sub', 'sup', 'u', 's'],
		ALLOWED_ATTR: ['class']
	}
} satisfies MermaidConfig;

/** What `A@{ … }` may set: plain values of known keys. `img` loads a picture from a URL. */
const NODE_KEYS =
	'shape|label|w|h|pos|form|constraint|icon|animate|animation|curve|assigned|ticket|priority';
const NODE_OPTIONS = new RegExp(
	String.raw`^\s*(?:(?:${NODE_KEYS})\s*:\s*(?:"[^"\\]*"|'[^'\\]*'|[\w.-]+(?: [\w.-]+)*)\s*(?:,\s*|\n\s*|$))*$`
);

/** CSS that can name a file, in the statements that take CSS. A backslash can spell any of it. */
const STYLE_LOADS =
	/\b(?:style|classDef|linkStyle)\b[^\n]*(?:\\|\/\/|\b(?:url|src|image|image-set|cross-fade)\s*\()/i;

/** An actor's icon in a sequence diagram (`properties A: {"icon": "https://…"}`). */
const ACTOR_PROPERTIES = /\b(?:properties|details)\b[^\n]*:\s*\{/i;

/** A tag that loads something or takes input, also with its `<` as an entity (`<<image>>` is a UML stereotype). */
const LOADING_TAG =
	/(?<!<)(?:<|&lt;?|#lt;|&?#0*60;|&?#x0*3c;)\s*(?:img|image|picture|source|video|audio|track|iframe|frame|object|embed|link|style|base|meta|svg|use|body|table|td|th|form|input|button)\b/i;

/** Whether drawing this diagram could load something from another site. */
export function mermaidLoadsRemote(source: string): boolean {
	for (const [, afterBrace] of source.matchAll(/@\s*\{([^]*?)(?=@\s*\{|$)/g)) {
		const end = afterBrace.replace(/"[^"]*"|'[^']*'/g, (s) => '_'.repeat(s.length)).indexOf('}');
		if (end === -1 || !NODE_OPTIONS.test(afterBrace.slice(0, end))) return true;
	}
	return [STYLE_LOADS, ACTOR_PROPERTIES, LOADING_TAG].some((pattern) => pattern.test(source));
}

export const safeMermaid: typeof mermaid = {
	...mermaid,
	getMermaid(config) {
		const instance = mermaid.getMermaid(config);
		return {
			initialize: (c) => instance.initialize(c),
			render: async (id, source) => {
				if (mermaidLoadsRemote(source)) {
					throw new Error('This diagram loads content from another site, so it is not shown');
				}
				return instance.render(id, source);
			}
		};
	}
};
