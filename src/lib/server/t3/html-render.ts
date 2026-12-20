// Serves the pages coding agents publish with T3 Code's `html_render` tool
// (see $lib/html-render.ts). T3's stored copy is preferred: it has the agent's
// local images inlined and T3's bootstrap injected. When T3 can't provide it
// (machine offline, environment removed, page expired) the page is rebuilt
// from the tool call's own HTML with an equivalent bootstrap.

import {
	HOST_CONTEXT_CHANGED_METHOD,
	OPEN_LINK_METHOD,
	SIZE_CHANGED_METHOD,
	blankNonMarkup,
	declaresColorScheme,
	inlineHtml,
	isHtmlRenderToolName,
	readHtmlRender
} from '$lib/html-render.js';
import { decryptSecret } from '../crypto.js';
import type { Db } from '../db/index.js';
import { getCodingConversationForUser } from '../db/repo/coding-conversations.js';
import { getCodingEnvironment } from '../db/repo/coding-environments.js';
import { createLogger } from '../logger.js';
import { t3FetchBinary, type T3Connection } from './client.js';
import { acquireT3Connection } from './pool.js';
import { CodingTaskError } from './tasks.js';

const log = createLogger('t3-html-render');

const MAX_PAGE_BYTES = 10 * 1024 * 1024;

/**
 * The page runs in a sandbox without `allow-same-origin`, so it gets an opaque
 * origin even though Chatty serves it: it can't read Chatty's cookies, storage
 * or DOM, and its requests to Chatty are cross-site (SameSite cookies aren't
 * sent). Scripts may load from anywhere, as on T3, so pages can use CDNs.
 * Only Chatty may frame it; it can't navigate the top window or open popups.
 * Network access isn't limited: with no Chatty credentials to reach, a page
 * calling other hosts is no different from opening it in a browser.
 */
export const HTML_RENDER_CSP =
	"sandbox allow-scripts allow-forms allow-downloads; frame-ancestors 'self'; base-uri 'none'; form-action 'none'";

const SANDBOXED_HTML_HEADERS = {
	'content-type': 'text/html; charset=utf-8',
	'content-security-policy': HTML_RENDER_CSP,
	'x-content-type-options': 'nosniff',
	'referrer-policy': 'no-referrer',
	'cache-control': 'private, no-store'
};

/** An agent's HTML, served under HTML_RENDER_CSP (framed by Chatty or opened in its own tab). */
export function sandboxedHtmlResponse(html: string, status = 200): Response {
	return new Response(html, { status, headers: SANDBOXED_HTML_HEADERS });
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** An error shown in place of the page (Chatty's own error page may not be framed). */
export function sandboxedHtmlError(status: number, message: string): Response {
	const html = `<!doctype html><meta charset="utf-8"><body style="margin:0;padding:16px;font:13px system-ui,sans-serif;color:#888">${escapeHtml(message)}</body>`;
	return sandboxedHtmlResponse(html, status);
}

export interface HtmlRenderPage {
	html: string;
	source: 't3' | 'local';
}

export interface StoredPart {
	type?: string;
	toolName?: string;
	toolCallId?: string;
	state?: string;
	input?: unknown;
	output?: unknown;
}

/** The `html_render` call `toolCallId` in the conversation's assistant messages. */
function findPart(db: Db, conversationId: string, toolCallId: string): StoredPart | null {
	const needle = JSON.stringify(toolCallId).slice(1, -1);
	const rows = db
		.prepare(
			`SELECT parts FROM messages
			 WHERE conversation_id = ? AND role = 'assistant' AND instr(parts, ?) > 0`
		)
		.all(conversationId, needle) as { parts: string }[];
	for (const { parts } of rows) {
		let parsed: unknown;
		try {
			parsed = JSON.parse(parts);
		} catch {
			continue;
		}
		if (!Array.isArray(parsed)) continue;
		const part = (parsed as StoredPart[]).find(
			(p) => p?.toolCallId === toolCallId && isHtmlRenderToolName(p.toolName)
		);
		if (part) return part;
	}
	return null;
}

export async function fetchHtmlRenderPage(
	db: Db,
	userId: string,
	conversationId: string,
	toolCallId: string
): Promise<HtmlRenderPage> {
	if (!getCodingConversationForUser(db, userId, conversationId)) {
		throw new CodingTaskError(404, 'Coding task not found');
	}
	const part = findPart(db, conversationId, toolCallId);
	if (!part) throw new CodingTaskError(404, 'Page not found');
	return loadHtmlRenderPage(db, userId, conversationId, part);
}

/** The page of one html_render tool part: T3's stored copy, else the call's own HTML. */
export async function loadHtmlRenderPage(
	db: Db,
	userId: string,
	conversationId: string,
	part: StoredPart
): Promise<HtmlRenderPage> {
	const coding = getCodingConversationForUser(db, userId, conversationId);
	if (!coding) throw new CodingTaskError(404, 'Coding task not found');
	const ref = readHtmlRender({ ...part, type: part.type ?? '' });
	if (!ref) throw new CodingTaskError(404, 'Page not found');

	if (ref.attachmentId && coding.environment_id) {
		const env = getCodingEnvironment(db, userId, coding.environment_id);
		if (env && env.enabled === 1) {
			try {
				const html = await fetchFromT3(env, ref.attachmentId);
				if (html !== null) return { html, source: 't3' };
			} catch (e) {
				log.warn('Could not load an HTML render from T3; using the tool input', {
					conversationId,
					error: e instanceof Error ? e.message : String(e)
				});
			}
		}
	}
	const html = inlineHtml(part);
	if (!html) throw new CodingTaskError(404, 'This page is no longer available from T3 Code');
	return { html: injectHtmlRenderBootstrap(html), source: 'local' };
}

async function fetchFromT3(
	env: NonNullable<ReturnType<typeof getCodingEnvironment>>,
	attachmentId: string
): Promise<string | null> {
	let relativeUrl: string | null;
	const lease = acquireT3Connection(env);
	try {
		const conn: T3Connection = await lease.connection();
		const result = await conn.call<{ relativeUrl?: unknown }>('assets.createUrl', {
			resource: {
				_tag: 'attachment',
				attachmentId,
				mimeType: 'text/html',
				disposition: 'inline'
			}
		});
		relativeUrl = typeof result?.relativeUrl === 'string' ? result.relativeUrl : null;
	} finally {
		lease.release();
	}
	// Signed URLs are always same-server paths; refuse anything else.
	if (!relativeUrl || !relativeUrl.startsWith('/api/assets/')) return null;
	const file = await t3FetchBinary(
		env.base_url,
		decryptSecret(env.token_enc),
		relativeUrl,
		MAX_PAGE_BYTES
	);
	if (!file || !file.contentType.toLowerCase().startsWith('text/html')) return null;
	return new TextDecoder().decode(file.bytes);
}

// ── fallback bootstrap ───────────────────────────────────────────────────
// Mirrors what T3 injects into stored pages: the base sheet, theme updates
// from the host, auto height, and opening http(s) links through the host.

const BASE_CSS =
	'html{box-sizing:border-box;padding:8px;background:var(--background);color:var(--foreground);font-family:var(--font-sans);font-size:14px;line-height:1.5;-webkit-font-smoothing:antialiased;-webkit-text-size-adjust:100%;scrollbar-width:none}html::-webkit-scrollbar{display:none}body{margin:0}code,kbd,pre,samp{font-family:var(--font-mono)}:where(:focus-visible){outline:2px solid var(--ring)}';

/** Until the host sends its theme. */
const DEFAULT_CSS = `:root{color-scheme:light dark;--background:transparent;--foreground:CanvasText;--font-sans:system-ui,sans-serif;--font-mono:ui-monospace,monospace;--radius:0.625rem}${BASE_CSS}`;

const BOOTSTRAP_SCRIPT = `(function(){var s=document.getElementById("t3-theme"),n=0,P=window.parent!==window?window.parent:null;if(!s)return;var b=${JSON.stringify(BASE_CSS)};function a(t){if(!t||typeof t!=="object"||!t.variables||typeof t.variables!=="object")return;var c=":root{color-scheme:"+(t.appearance==="light"?"light":"dark")+";";for(var k in t.variables){if(/^--[a-z0-9-]+$/.test(k))c+=k+":"+String(t.variables[k]).replace(/[;{}<>\\\\]/g,"")+";";}s.textContent=c+"}"+b;}window.addEventListener("message",function(e){var d=e.data,p=d&&d.params;if(e.source===P&&d&&d.jsonrpc==="2.0"&&d.method===${JSON.stringify(HOST_CONTEXT_CHANGED_METHOD)}&&p&&p.styles)a({appearance:p.theme,variables:p.styles.variables});});if(!P)return;document.addEventListener("click",function(e){var l=e.isTrusted?e.composedPath().find(function(t){return t&&t.matches&&t.matches("a[href]");}):null,u;if(!l)return;try{u=new URL(l.getAttribute("href"),document.baseURI);}catch(x){return;}if(!/^https?:$/.test(u.protocol)||u.href.split("#")[0]===location.href.split("#")[0])return;e.preventDefault();P.postMessage({jsonrpc:"2.0",id:"t3-link-"+(++n),method:${JSON.stringify(OPEN_LINK_METHOD)},params:{url:u.href}},"*");},true);var h,o,z=function(){var r=document.documentElement,v=Math.ceil(r.scrollHeight>r.clientHeight?r.scrollHeight:r.getBoundingClientRect().height);if(v===h)return;h=v;P.postMessage({jsonrpc:"2.0",method:${JSON.stringify(SIZE_CHANGED_METHOD)},params:{height:v}},"*");};if(window.ResizeObserver){o=new ResizeObserver(z);o.observe(document.documentElement);}document.addEventListener("DOMContentLoaded",function(){if(o&&document.body)o.observe(document.body);z();});window.addEventListener("load",z);})();`;

function bootstrapMarkup(scan: string): string {
	return [
		/<meta\s[^>]*charset/i.test(scan.slice(0, 4096)) ? '' : '<meta charset="utf-8">',
		/<meta\s[^>]*name\s*=\s*["']?viewport/i.test(scan)
			? ''
			: '<meta name="viewport" content="width=device-width, initial-scale=1">',
		`<style id="t3-theme">${DEFAULT_CSS}</style>`,
		`<script>${BOOTSTRAP_SCRIPT}</script>`
	].join('');
}

/** Inserts the bootstrap at the start of the page's head (adding one if missing). */
export function injectHtmlRenderBootstrap(html: string): string {
	const scan = blankNonMarkup(html);
	return injectIntoHead(html, scan, bootstrapMarkup(scan));
}

export type PreviewColorScheme = 'light' | 'dark';

/**
 * Gives a page without a declared color scheme one: the viewer's choice, or
 * else the viewer's system theme. Otherwise browsers paint it a light canvas,
 * which hides the light text of pages written for a dark host. A page that
 * picks its own scheme is left alone.
 */
export function withDefaultColorScheme(html: string, scheme?: PreviewColorScheme | null): string {
	if (declaresColorScheme(html)) return html;
	const content = scheme ?? 'light dark';
	const markup = `<meta name="color-scheme" content="${content}">`;
	return injectIntoHead(html, blankNonMarkup(html), markup);
}

const TRUNCATED_NOTICE =
	'<div role="status" style="position:fixed;inset:auto 12px 12px auto;z-index:2147483647;max-width:calc(100vw - 24px);padding:6px 10px;border-radius:6px;background:#78350f;color:#fff;font:12px/1.4 system-ui,sans-serif;box-shadow:0 2px 8px rgba(0,0,0,.3)">Only the first part of this file could be read, so the page may look broken.</div>';

/** A page cut off at T3's read limit, with a note saying so (appended, so it lands in the body). */
export function withTruncatedNotice(html: string): string {
	return html + TRUNCATED_NOTICE;
}

/** `markup` at the start of the page's head (adding one if missing); `scan` is `blankNonMarkup(html)`. */
function injectIntoHead(html: string, scan: string, markup: string): string {
	const headOpen = /<head(?:\s[^>]*)?>/i.exec(scan);
	if (headOpen) {
		const at = headOpen.index + headOpen[0].length;
		return html.slice(0, at) + markup + html.slice(at);
	}
	const htmlOpen = /<html(?:\s[^>]*)?>/i.exec(scan);
	if (htmlOpen) {
		const at = htmlOpen.index + htmlOpen[0].length;
		return `${html.slice(0, at)}<head>${markup}</head>${html.slice(at)}`;
	}
	const doctype = /^\s*<!doctype[^>]*>/i.exec(html);
	if (doctype) {
		const at = doctype[0].length;
		return `${html.slice(0, at)}<head>${markup}</head>${html.slice(at)}`;
	}
	return `<!doctype html><head>${markup}</head>${html}`;
}
