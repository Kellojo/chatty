// A real browser the model can drive: open pages, read them as accessibility
// snapshots, click, type and take screenshots. Each chat gets its own isolated
// browser context in a shared remote Chromium (see browser/sessions.ts), and the
// user can watch it live in the chat's browser preview.
//
// Reading pages is `fetch`'s job (cheaper, no browser). These tools are for
// pages that have to be used: forms, logins the user does by hand in the
// preview, apps that only work with clicks, and checking how something looks.

import { createHash, randomUUID } from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { saveDownloads } from '../../browser/downloads.js';
import {
	activeTab,
	BrowserUnavailableError,
	closeSession,
	goBack,
	listTabs,
	navigate,
	pageSnapshot,
	newTab,
	pointAt,
	selectTab,
	tabInfo,
	withSession,
	within,
	type BrowserSession
} from '../../browser/sessions.js';
import {
	BOT_CHECK_NOTE,
	checkWebUrl,
	condenseSnapshot,
	describeBrowserError,
	diffSnapshots,
	findInSnapshot,
	isBotCheck,
	PART_LEAD,
	SNAPSHOT_MAX_CHARS,
	trimSnapshot
} from '../../browser/snapshot.js';
import { getDb } from '../../db/index.js';
import { createAttachment } from '../../db/repo/attachments.js';
import { ensureAttachmentsDir } from '../../workspaces.js';
import type { CallerContext } from '../types.js';
import { err } from './shared.js';

const SCREENSHOT_MAX_WIDTH = 1280;
const SCREENSHOT_MAX_HEIGHT = 8000;
const MODEL_IMAGE_WIDTH = 1024;
const MODEL_IMAGE_MAX_HEIGHT = 1600;
const WAIT_MAX_SECONDS = 10;
/** How long a call waits for a file that is still downloading. */
const DOWNLOAD_WAIT_MS = 10_000;

type Tab = Awaited<ReturnType<typeof activeTab>>;

async function pageHeader(session: BrowserSession, tab: Tab): Promise<string> {
	const title = await within(tab.page.title(), 5_000, '');
	const tabs = listTabs(session);
	const index = tabs.findIndex((t) => t.id === tab.id) + 1;
	const where = tabs.length > 1 ? ` (tab ${index} of ${tabs.length})` : '';
	return `Page: ${title || '(untitled)'} — ${tab.page.url()}${where}`;
}

/**
 * The last full snapshot the model got of each page, so an action can answer with
 * only what changed (see diffSnapshots). Weak: closed pages drop out on their own.
 */
const lastSeen = new WeakMap<Tab['page'], { url: string; snapshot: string }>();

/** Header and snapshot as the model sees them, with a note when the page is a bot check. */
function pageText(header: string, snap: string): string {
	const page = `${header}\n\n${snap}`;
	return isBotCheck(page) ? `${page}\n\n${BOT_CHECK_NOTE}` : page;
}

/**
 * The page as the model sees it after a call: where it is, plus a snapshot. With
 * `changes`, an action on the same page answers with what it changed instead.
 */
async function pageResult(
	session: BrowserSession,
	tab: Tab,
	lead: string,
	opts: { changes?: boolean; maxChars?: number } = {}
): Promise<CallToolResult> {
	const header = await pageHeader(session, tab);
	let snap: string;
	try {
		const raw = await pageSnapshot(tab.page);
		const url = tab.page.url();
		const before = lastSeen.get(tab.page);
		lastSeen.set(tab.page, { url, snapshot: raw });
		const diff = opts.changes && before?.url === url ? diffSnapshots(before.snapshot, raw) : null;
		snap = diff
			? trimSnapshot(diff, SNAPSHOT_MAX_CHARS)
			: trimSnapshot(condenseSnapshot(raw), opts.maxChars ?? SNAPSHOT_MAX_CHARS);
	} catch (e) {
		snap = `[No snapshot: ${describeBrowserError(e)}]`;
	}
	return {
		content: [{ type: 'text', text: `${lead}\n${pageText(header, snap)}` }],
		structuredContent: { tabId: tab.id, url: tab.page.url() }
	};
}

/**
 * Puts a note in front of a result's text. On its first line, which stays in the
 * history when the page itself is dropped from it (see pruneBrowserSnapshots).
 */
function withNote(result: CallToolResult, note: string): CallToolResult {
	const [first, ...rest] = result.content;
	if (!note || first?.type !== 'text') return result;
	return { ...result, content: [{ ...first, text: `${note} ${first.text}` }, ...rest] };
}

export function createBrowserServer(ctx: CallerContext): McpServer {
	const server = new McpServer({ name: 'browser', version: '1.0.0' });

	/** Runs a call on this chat's browser and turns failures into one line for the model. */
	const call = async (
		signal: AbortSignal,
		fn: (session: BrowserSession) => Promise<CallToolResult>
	): Promise<CallToolResult> => {
		if (!ctx.conversationId) return err('the browser is only available in a chat');
		const key = ctx.conversationId;
		if (signal.aborted) return err('cancelled');
		try {
			const work = withSession(key, ctx.userId, async (session) => {
				const result = await fn(session);
				return withNote(
					result,
					await saveDownloads(session.downloads, ctx.workspaceDir, DOWNLOAD_WAIT_MS)
				);
			});
			return await abortable(work, signal);
		} catch (e) {
			if (e instanceof BrowserUnavailableError) return err(e.message);
			if (signal.aborted) return err('cancelled');
			return err(describeBrowserError(e));
		}
	};

	const ref = z
		.string()
		.min(1)
		.max(32)
		.describe('Element ref from the latest snapshot, e.g. "e12"');

	server.registerTool(
		'browser_open',
		{
			description:
				'Open a web page in a real browser (runs JavaScript, keeps cookies for this chat) and get ' +
				'an accessibility snapshot with element refs for browser_click and browser_type. Use ' +
				'fetch instead when you only need to read a page. The user can watch the browser live ' +
				'and take control of it: logins, 2FA and bot checks (CAPTCHA, Cloudflare) are theirs to ' +
				'do. Ask them to press "Take control" in the browser preview, finish there and hand ' +
				'control back; never ask for passwords in the chat. Files the page downloads, and PDFs ' +
				"it opens, are saved to downloads/ in the chat's workspace.",
			inputSchema: { url: z.string().min(1).max(4096).describe('http(s) URL') }
		},
		async ({ url }, extra) => {
			let href: string;
			try {
				href = checkWebUrl(url);
			} catch (e) {
				return err((e as Error).message);
			}
			return call(extra.signal, async (session) => {
				const tab = await activeTab(session);
				await navigate(tab, href);
				return pageResult(session, tab, 'Opened.');
			});
		}
	);

	server.registerTool(
		'browser_snapshot',
		{
			description:
				'Accessibility snapshot of the current page (or of one element, by ref) with element refs. ' +
				'The footer is collapsed and long pages are cut off: use browser_find, or pass a ref ' +
				'to expand one part.',
			inputSchema: {
				ref: ref.optional(),
				depth: z.number().int().min(1).max(50).optional().describe('Limit nesting depth')
			}
		},
		async ({ ref: target, depth }, extra) =>
			call(extra.signal, async (session) => {
				const tab = await activeTab(session);
				if (!target && !depth) return pageResult(session, tab, 'Snapshot.');
				const header = await pageHeader(session, tab);
				const part = trimSnapshot(
					await pageSnapshot(tab.page, { ref: target, depth }),
					SNAPSHOT_MAX_CHARS
				);
				const what = target ? `${PART_LEAD} ${target}` : `${PART_LEAD}s down to depth ${depth}`;
				return {
					content: [{ type: 'text', text: pageText(header, `${what}:\n${part}`) }],
					structuredContent: { tabId: tab.id }
				};
			})
	);

	server.registerTool(
		'browser_find',
		{
			description:
				'Find elements on the current page whose text or label contains a phrase, with their refs. ' +
				'Much cheaper than a full snapshot.',
			inputSchema: { text: z.string().min(1).max(200) }
		},
		async ({ text: query }, extra) =>
			call(extra.signal, async (session) => {
				const tab = await activeTab(session);
				const snap = await pageSnapshot(tab.page);
				return {
					content: [{ type: 'text', text: findInSnapshot(snap, query) }],
					structuredContent: { tabId: tab.id }
				};
			})
	);

	server.registerTool(
		'browser_click',
		{
			description:
				'Click an element by its ref. Answers with what changed on the page, or with the new ' +
				'page when the click navigated.',
			inputSchema: {
				ref,
				double: z.boolean().optional().describe('Double-click'),
				button: z.enum(['left', 'right', 'middle']).optional()
			}
		},
		async ({ ref: target, double, button }, extra) =>
			call(extra.signal, async (session) => {
				const tab = await activeTab(session);
				const locator = tab.page.getByRef(target);
				await pointAt(session, tab, locator, 'click');
				if (double) await locator.dblclick({ button });
				else await locator.click({ button });
				await settle(tab);
				// A click can open a tab; report the one now in front.
				const current = await activeTab(session);
				return pageResult(session, current, 'Clicked.', { changes: true });
			})
	);

	server.registerTool(
		'browser_type',
		{
			description:
				'Replace the text in an input or text area (by ref) with new text, optionally pressing Enter after.',
			inputSchema: {
				ref,
				text: z.string().max(10_000),
				submit: z.boolean().optional().describe('Press Enter afterwards')
			}
		},
		async ({ ref: target, text: value, submit }, extra) =>
			call(extra.signal, async (session) => {
				const tab = await activeTab(session);
				const locator = tab.page.getByRef(target);
				await pointAt(session, tab, locator, 'move');
				await locator.fill(value);
				if (submit) {
					await locator.press('Enter');
					await settle(tab);
				}
				return pageResult(session, tab, submit ? 'Typed and submitted.' : 'Typed.', {
					changes: true
				});
			})
	);

	server.registerTool(
		'browser_select',
		{
			description: 'Choose options in a select element (by ref), by value or visible label.',
			inputSchema: { ref, values: z.array(z.string().max(500)).min(1).max(20) }
		},
		async ({ ref: target, values }, extra) =>
			call(extra.signal, async (session) => {
				const tab = await activeTab(session);
				const locator = tab.page.getByRef(target);
				await pointAt(session, tab, locator, 'move');
				await locator.selectOption(values);
				return pageResult(session, tab, 'Selected.', { changes: true });
			})
	);

	server.registerTool(
		'browser_press',
		{
			description:
				'Press a key or shortcut on the focused element, e.g. "Enter", "Escape", "ArrowDown", "Control+A".',
			inputSchema: { key: z.string().min(1).max(64) }
		},
		async ({ key }, extra) =>
			call(extra.signal, async (session) => {
				const tab = await activeTab(session);
				await tab.page.keyboard.press(key);
				await settle(tab);
				return pageResult(session, tab, `Pressed ${key}.`, { changes: true });
			})
	);

	server.registerTool(
		'browser_wait',
		{
			description: `Wait until a text appears on the page, or for a number of seconds (at most ${WAIT_MAX_SECONDS}).`,
			inputSchema: {
				text: z.string().min(1).max(200).optional(),
				seconds: z.number().min(0.1).max(WAIT_MAX_SECONDS).optional()
			}
		},
		async ({ text: wanted, seconds }, extra) => {
			if (!wanted && !seconds) return err('pass text or seconds');
			return call(extra.signal, async (session) => {
				const tab = await activeTab(session);
				if (wanted) {
					await tab.page.getByText(wanted).first().waitFor({ timeout: 15_000 });
				} else {
					await tab.page.waitForTimeout((seconds ?? 1) * 1000);
				}
				return pageResult(session, tab, 'Done waiting.', { changes: true });
			});
		}
	);

	server.registerTool(
		'browser_back',
		{ description: 'Go back to the previous page.', inputSchema: {} },
		async (_args, extra) =>
			call(extra.signal, async (session) => {
				const tab = await activeTab(session);
				const went = await goBack(tab);
				return pageResult(session, tab, went ? 'Went back.' : 'There is no previous page.', {
					changes: true
				});
			})
	);

	server.registerTool(
		'browser_tabs',
		{
			description:
				'List the browser tabs, open a new one (optionally at a URL), switch to one, or close one.',
			inputSchema: {
				action: z.enum(['list', 'new', 'select', 'close']),
				index: z
					.number()
					.int()
					.min(1)
					.optional()
					.describe('Tab number from the list (select, close)'),
				url: z.string().max(4096).optional().describe('For new')
			}
		},
		async ({ action, index, url }, extra) => {
			let href: string | null = null;
			if (url) {
				try {
					href = checkWebUrl(url);
				} catch (e) {
					return err((e as Error).message);
				}
			}
			return call(extra.signal, async (session) => {
				const byIndex = () => {
					const tab = index ? listTabs(session)[index - 1] : undefined;
					if (!tab) throw new BrowserUnavailableError(`there is no tab ${index ?? ''}`.trim());
					return tab;
				};
				if (action === 'new') {
					const tab = await newTab(session);
					if (href) await navigate(tab, href);
					return pageResult(session, tab, 'Opened a new tab.', href ? {} : { maxChars: 500 });
				}
				if (action === 'select') {
					const tab = selectTab(session, byIndex().id);
					return pageResult(session, tab, 'Switched tab.');
				}
				if (action === 'close') {
					await byIndex().page.close();
				}
				const tabs = listTabs(session);
				if (tabs.length === 0) return { content: [{ type: 'text', text: 'No tabs are open.' }] };
				const lines = await Promise.all(
					tabs.map(async (t, i) => {
						const title = await within(t.page.title(), 5_000, '');
						const mark = t.id === session.activeTabId ? ' (current)' : '';
						return `${i + 1}. ${title || '(untitled)'} — ${tabInfo(t).url ?? 'about:blank'}${mark}`;
					})
				);
				return {
					content: [
						{
							type: 'text',
							text: `${action === 'close' ? 'Closed. ' : ''}Tabs:\n${lines.join('\n')}`
						}
					]
				};
			});
		}
	);

	server.registerTool(
		'browser_screenshot',
		{
			description:
				'Screenshot of the current page, shown to the user in the chat. Use it to check how ' +
				'something looks; use snapshots to find and use elements.',
			inputSchema: {
				fullPage: z.boolean().optional().describe('The whole scrollable page, not just the window')
			}
		},
		async ({ fullPage }, extra) => {
			const conversationId = ctx.conversationId;
			if (!conversationId) return err('the browser is only available in a chat');
			return call(extra.signal, async (session) => {
				const tab = await activeTab(session);
				const png = await tab.page.screenshot({ fullPage: fullPage === true, timeout: 15_000 });
				const sharp = await loadSharp();
				// The user's copy; full pages are capped so a never-ending feed stays a file.
				const jpeg = await sharp(png)
					.resize({
						width: SCREENSHOT_MAX_WIDTH,
						height: SCREENSHOT_MAX_HEIGHT,
						fit: 'inside',
						withoutEnlargement: true
					})
					.jpeg({ quality: 80 })
					.toBuffer();
				// The model's copy is smaller: it's replayed with the history on every later turn.
				const forModel = await modelCopy(png);
				const dir = await ensureAttachmentsDir(conversationId);
				const filename = `${randomUUID()}-screenshot.jpg`;
				await fsp.writeFile(path.join(dir, filename), jpeg);
				const row = createAttachment(getDb(), {
					kind: 'image',
					path: path.join(conversationId, 'attachments', filename),
					mime: 'image/jpeg',
					sha256: createHash('sha256').update(jpeg).digest('hex')
				});
				const header = await pageHeader(session, tab);
				return {
					content: [
						{ type: 'text', text: `Screenshot taken and shown to the user.\n${header}` },
						{ type: 'image', data: forModel.toString('base64'), mimeType: 'image/jpeg' }
					],
					structuredContent: { attachmentIds: [row.id], tabId: tab.id }
				};
			});
		}
	);

	server.registerTool(
		'browser_close',
		{
			description: "Close this chat's browser when done; its cookies and tabs are discarded.",
			inputSchema: {}
		},
		async () => {
			if (!ctx.conversationId) return err('the browser is only available in a chat');
			await closeSession(ctx.conversationId);
			return { content: [{ type: 'text', text: 'Browser closed.' }] };
		}
	);

	return server;
}

/**
 * sharp is a native module, so it's loaded on first use: if its binary is
 * missing for this platform, only screenshots fail, not the server's startup.
 */
async function loadSharp() {
	return (await import('sharp')).default;
}

/** The model's copy: at most 1024 px wide, and only the top of a tall page. */
async function modelCopy(png: Buffer): Promise<Buffer> {
	const sharp = await loadSharp();
	const resized = await sharp(png)
		.resize({ width: MODEL_IMAGE_WIDTH, withoutEnlargement: true })
		.toBuffer({ resolveWithObject: true });
	const { width, height } = resized.info;
	return sharp(resized.data)
		.extract({ left: 0, top: 0, width, height: Math.min(height, MODEL_IMAGE_MAX_HEIGHT) })
		.jpeg({ quality: 70 })
		.toBuffer();
}

/** Lets a click's navigation or re-render start before the page is read again. */
async function settle(tab: Tab): Promise<void> {
	await tab.page.waitForLoadState('domcontentloaded', { timeout: 5_000 }).catch(() => undefined);
	await tab.page.waitForTimeout(300);
}

/**
 * Stops waiting when the turn is cancelled. The browser call itself runs on (it
 * has its own timeouts) and still holds the chat's queue until it ends.
 */
function abortable<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
	if (signal.aborted) return Promise.reject(new Error('cancelled'));
	return new Promise<T>((resolve, reject) => {
		const onAbort = () => reject(new Error('cancelled'));
		signal.addEventListener('abort', onAbort, { once: true });
		work.then(
			(v) => {
				signal.removeEventListener('abort', onAbort);
				resolve(v);
			},
			(e) => {
				signal.removeEventListener('abort', onAbort);
				reject(e);
			}
		);
	});
}
