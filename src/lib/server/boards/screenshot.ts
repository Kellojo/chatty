// canvas_screenshot: a picture of the whole board, a frame, or one item, taken in the shared
// headless browser (see browser/sessions.ts withRenderPage). An HTML page is rendered on its own at
// its item's size (or its whole scroll height), as the user would see it; boards and frames go
// through render.ts. Lets an agent look at what it built, e.g. between iterations of a page.

import fs from 'node:fs/promises';
import type { Page } from 'playwright-core';
import type { BoardItem } from '$lib/boards/items.js';
import type { Db } from '../db/index.js';
import { getConversationAttachment } from '../db/repo/attachments.js';
import { withRenderPage } from '../browser/sessions.js';
import { resolveAttachment } from '../workspaces.js';
import { getItemHtml, listBoardItems, type BoardRow } from './repo.js';
import { BoardOpError } from './service.js';
import { boardRenderDocument, itemsToRender, type RenderTheme } from './render.js';

const JPEG_QUALITY = 80;
/** A page's width is kept between these (CSS px). */
const PAGE_WIDTH = { min: 200, max: 1920 };
/** The most of a page's scroll height a full-page shot covers. */
const MAX_PAGE_HEIGHT = 6000;
/** Images embedded into a board picture: per image and in total. */
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_IMAGES_BYTES = 24 * 1024 * 1024;
/** How long to wait for a page's network to go quiet (CDNs, fonts) before shooting. */
const SETTLE_MS = 3000;

export interface CanvasShot {
	jpeg: Buffer;
	width: number;
	height: number;
	/** One line on what the picture shows. */
	caption: string;
}

export interface ShotOptions {
	/** An item or frame id; the whole board when left out. */
	target?: string;
	/** HTML items: this version instead of the current one. */
	version?: number;
	/** HTML items: the whole scroll height, not just the item's box. */
	fullPage?: boolean;
	theme: RenderTheme;
}

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, Math.round(v)));

/** Loads `html` and waits for it to settle: load, a quiet network, fonts. */
async function loadAndSettle(page: Page, html: string): Promise<void> {
	await page.setContent(html, { waitUntil: 'load' });
	await page.waitForLoadState('networkidle', { timeout: SETTLE_MS }).catch(() => undefined);
	await page
		.evaluate(() => Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 1000))]))
		.catch(() => undefined);
}

async function shootPage(item: BoardItem, html: string, n: number, opts: ShotOptions) {
	const width = clamp(item.w, PAGE_WIDTH.min, PAGE_WIDTH.max);
	const height = clamp(item.h, 1, MAX_PAGE_HEIGHT);
	return withRenderPage({ width, height, colorScheme: opts.theme }, async (page) => {
		await loadAndSettle(page, html);
		let shotHeight = height;
		if (opts.fullPage) {
			const scroll = await page.evaluate(() =>
				Math.max(document.documentElement.scrollHeight, document.body?.scrollHeight ?? 0)
			);
			shotHeight = clamp(scroll, 1, MAX_PAGE_HEIGHT);
		}
		const jpeg = await page.screenshot({
			type: 'jpeg',
			quality: JPEG_QUALITY,
			fullPage: opts.fullPage === true,
			clip: { x: 0, y: 0, width, height: shotHeight }
		});
		const title = typeof item.props.title === 'string' ? item.props.title : 'page';
		const cut =
			opts.fullPage && shotHeight === MAX_PAGE_HEIGHT ? ` (cut at ${MAX_PAGE_HEIGHT} px)` : '';
		return {
			jpeg,
			width,
			height: shotHeight,
			caption: `${item.id} "${title}" v${n}, ${width}×${shotHeight} px, ${opts.theme}${cut}`
		};
	});
}

/** Image items' sources: attachments inlined as data: URLs, http(s) URLs as they are. */
async function imageSources(
	db: Db,
	conversationId: string,
	items: readonly BoardItem[]
): Promise<Map<string, string>> {
	const out = new Map<string, string>();
	let budget = MAX_IMAGES_BYTES;
	for (const item of items) {
		if (item.type !== 'image') continue;
		const { attachmentId, src } = item.props as { attachmentId?: unknown; src?: unknown };
		if (typeof attachmentId === 'string') {
			const row = getConversationAttachment(db, conversationId, attachmentId);
			if (!row || !row.mime.startsWith('image/') || row.mime.includes('svg')) continue;
			try {
				const bytes = await fs.readFile(await resolveAttachment(row.path));
				if (bytes.length > MAX_IMAGE_BYTES || bytes.length > budget) continue;
				budget -= bytes.length;
				out.set(item.id, `data:${row.mime};base64,${bytes.toString('base64')}`);
			} catch {
				// Missing on disk: drawn as a placeholder.
			}
		} else if (typeof src === 'string' && /^https?:\/\//i.test(src)) {
			out.set(item.id, src);
		}
	}
	return out;
}

/** A picture of the board, a frame, or one item. Unknown targets are refused as BoardOpErrors. */
export async function screenshotBoard(
	db: Db,
	board: BoardRow,
	opts: ShotOptions
): Promise<CanvasShot> {
	const all = listBoardItems(db, board.id);
	const items = itemsToRender(all, opts.target);
	if (!items) throw new BoardOpError(`item ${opts.target} does not exist`);
	const [only] = items;
	if (opts.version !== undefined && only?.type !== 'html') {
		throw new BoardOpError('version is only for html items');
	}

	if (items.length === 1 && only.type === 'html') {
		const page = getItemHtml(db, board.id, only.id, opts.version);
		if (!page) throw new BoardOpError(`${only.id} has no version ${opts.version}`);
		return shootPage(only, page.content, page.n, opts);
	}

	const pages = new Map<string, string>();
	for (const item of items) {
		if (item.type !== 'html') continue;
		const page = getItemHtml(db, board.id, item.id);
		if (page) pages.set(item.id, page.content);
	}
	const images = await imageSources(db, board.conversation_id, items);
	const doc = boardRenderDocument(items, { theme: opts.theme, pages, images });
	const jpeg = await withRenderPage(
		{ width: doc.width, height: doc.height, colorScheme: opts.theme },
		async (page) => {
			await loadAndSettle(page, doc.html);
			return page.screenshot({ type: 'jpeg', quality: JPEG_QUALITY });
		}
	);
	const what = opts.target
		? `${opts.target} (${items.length} item${items.length === 1 ? '' : 's'})`
		: `the whole board (${items.length} item${items.length === 1 ? '' : 's'})`;
	const scaled = doc.scale < 1 ? `, scaled to ${Math.round(doc.scale * 100)}%` : '';
	return {
		jpeg,
		width: doc.width,
		height: doc.height,
		caption: `${what}, ${doc.width}×${doc.height} px${scaled}, ${opts.theme}`
	};
}
