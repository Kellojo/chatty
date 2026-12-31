// Pictures of a board, a frame, or some items: canvas_screenshot (a small JPEG for the model) and
// the user's image export (a sharp PNG). Taken in the shared
// headless browser (see browser/sessions.ts withRenderPage). An HTML page is rendered on its own at
// its item's size (or its whole scroll height), as the user would see it; boards and frames go
// through render.ts. Lets an agent look at what it built, e.g. between iterations of a page.

import fs from 'node:fs/promises';
import type { Page } from 'playwright-core';
import { htmlPageSize, type BoardItem } from '$lib/boards/items.js';
import type { Db } from '../db/index.js';
import { getConversationAttachment } from '../db/repo/attachments.js';
import { fetchAllowedImage } from '../net/image-access.js';
import { withRenderPage } from '../browser/sessions.js';
import { resolveAttachment } from '../workspaces.js';
import { pagePicture, type PictureSize } from './page-pictures.js';
import { getItemHtml, listBoardItems, type BoardRow } from './repo.js';
import { BoardOpError } from './service.js';
import { boardRenderDocument, itemsToRender, MAX_BOARD_SIDE, type RenderTheme } from './render.js';

const JPEG_QUALITY = 80;
/** A page's width is kept between these (CSS px). */
const PAGE_WIDTH = { min: 200, max: 1920 };
/** The most of a page's scroll height a full-page shot covers. */
const MAX_PAGE_HEIGHT = 6000;
/** Images embedded into a board picture: per image and in total. */
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_IMAGES_BYTES = 24 * 1024 * 1024;
/** Remote images fetched at once, and how long after the first a new batch may still start. */
const REMOTE_BATCH = 6;
const REMOTE_IMAGES_MS = 15_000;
/** How long to wait for a page's network to go quiet (blob: and data: loads) before shooting. */
const SETTLE_MS = 3000;

/** How a picture is taken: for the model to look at, or for the user to keep. */
interface ShotFormat {
	/** The longest side of a board picture in CSS px; larger boards are scaled down. */
	maxSide: number;
	/** Picture pixels per CSS px, for a picture of this size. */
	pixelRatio: (width: number, height: number) => number;
	image: { type: 'png' } | { type: 'jpeg'; quality: number };
}

const MODEL_FORMAT: ShotFormat = {
	maxSide: MAX_BOARD_SIDE,
	pixelRatio: () => 1,
	image: { type: 'jpeg', quality: JPEG_QUALITY }
};

/** The most pixels in an exported image: bounds the browser's memory (4 bytes each). */
const MAX_EXPORT_PIXELS = 32_000_000;
const EXPORT_FORMAT: ShotFormat = {
	maxSide: 5000,
	pixelRatio: (w, h) => Math.min(2, Math.sqrt(MAX_EXPORT_PIXELS / (w * h))),
	image: { type: 'png' }
};

/** Pictures shown in place of pages: `small` for up to a third of a page's size, `large` above. */
const pictureFormat = (maxRatio: number, maxPixels: number): ShotFormat => ({
	maxSide: MAX_BOARD_SIDE,
	pixelRatio: (w, h) => Math.min(maxRatio, Math.sqrt(maxPixels / (w * h))),
	image: { type: 'jpeg', quality: JPEG_QUALITY }
});
const PICTURE_FORMATS: Record<PictureSize, ShotFormat> = {
	small: pictureFormat(1, 500_000),
	large: pictureFormat(2, 2_000_000)
};

interface Shot {
	image: Buffer;
	width: number;
	height: number;
	/** Below 1 when a board was scaled down to fit. */
	scale: number;
}

export interface CanvasShot {
	jpeg: Buffer;
	width: number;
	height: number;
	/** One line on what the picture shows. */
	caption: string;
}

export interface ShotOptions {
	/** Whose image rules apply to remote images. */
	userId: string;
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
export async function loadAndSettle(page: Page, html: string): Promise<void> {
	await page.setContent(html, { waitUntil: 'load' });
	await page.waitForLoadState('networkidle', { timeout: SETTLE_MS }).catch(() => undefined);
	await page
		.evaluate(() => Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 1000))]))
		.catch(() => undefined);
}

async function shootPage(
	item: BoardItem,
	html: string,
	format: ShotFormat,
	opts: { theme: RenderTheme; fullPage?: boolean }
): Promise<Shot> {
	const size = htmlPageSize(item);
	const width = clamp(size.w, PAGE_WIDTH.min, PAGE_WIDTH.max);
	const height = clamp(size.h, 1, MAX_PAGE_HEIGHT);
	const deviceScaleFactor = format.pixelRatio(width, height);
	const view = { width, height, colorScheme: opts.theme, deviceScaleFactor };
	return withRenderPage(view, async (page) => {
		await loadAndSettle(page, html);
		let shotHeight = height;
		if (opts.fullPage) {
			const scroll = await page.evaluate(() =>
				Math.max(document.documentElement.scrollHeight, document.body?.scrollHeight ?? 0)
			);
			shotHeight = clamp(scroll, 1, MAX_PAGE_HEIGHT);
		}
		const image = await page.screenshot({
			...format.image,
			fullPage: opts.fullPage === true,
			clip: { x: 0, y: 0, width, height: shotHeight }
		});
		return { image, width, height: shotHeight, scale: 1 };
	});
}

/**
 * Image items' sources, all inlined as data: URLs. Remote images follow the same rules as on the
 * canvas (image-access.ts), so the browser never contacts a URL the model made up; one that is
 * refused or fails is drawn as a placeholder.
 */
export async function imageSources(
	db: Db,
	userId: string,
	conversationId: string,
	items: readonly BoardItem[]
): Promise<Map<string, string>> {
	const out = new Map<string, string>();
	const remote: Array<{ id: string; src: string }> = [];
	let budget = MAX_IMAGES_BYTES;
	const inline = (id: string, mime: string, bytes: Buffer) => {
		if (bytes.length > MAX_IMAGE_BYTES || bytes.length > budget) return;
		budget -= bytes.length;
		out.set(id, `data:${mime};base64,${bytes.toString('base64')}`);
	};
	for (const item of items) {
		if (item.type !== 'image') continue;
		const { attachmentId, src } = item.props as { attachmentId?: unknown; src?: unknown };
		if (typeof attachmentId === 'string') {
			const row = getConversationAttachment(db, conversationId, attachmentId);
			if (!row || !row.mime.startsWith('image/') || row.mime.includes('svg')) continue;
			try {
				inline(item.id, row.mime, await fs.readFile(await resolveAttachment(row.path)));
			} catch {
				// Missing on disk: drawn as a placeholder.
			}
		} else if (typeof src === 'string') {
			remote.push({ id: item.id, src });
		}
	}
	const deadline = Date.now() + REMOTE_IMAGES_MS;
	for (let i = 0; i < remote.length && budget > 0 && Date.now() < deadline; i += REMOTE_BATCH) {
		const batch = remote.slice(i, i + REMOTE_BATCH);
		const images = await Promise.all(batch.map((r) => fetchAllowedImage(db, userId, r.src)));
		images.forEach((image, k) => image && inline(batch[k].id, image.type, image.body));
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
	const items = itemsToRender(all, opts.target ? [opts.target] : undefined);
	if (!items) throw new BoardOpError(`item ${opts.target} does not exist`);
	const [only] = items;
	if (opts.version !== undefined && only?.type !== 'html') {
		throw new BoardOpError('version is only for html items');
	}

	if (items.length === 1 && only.type === 'html') {
		const page = getItemHtml(db, board.id, only.id, opts.version);
		if (!page) throw new BoardOpError(`${only.id} has no version ${opts.version}`);
		const shot = await shootPage(only, page.content, MODEL_FORMAT, opts);
		const title = typeof only.props.title === 'string' ? only.props.title : 'page';
		const cut =
			opts.fullPage && shot.height === MAX_PAGE_HEIGHT ? ` (cut at ${MAX_PAGE_HEIGHT} px)` : '';
		return {
			jpeg: shot.image,
			width: shot.width,
			height: shot.height,
			caption: `${only.id} "${title}" v${page.n}, ${shot.width}×${shot.height} px, ${opts.theme}${cut}`
		};
	}

	const shot = await shootItems(db, board, items, MODEL_FORMAT, opts);
	const what = opts.target
		? `${opts.target} (${items.length} item${items.length === 1 ? '' : 's'})`
		: `the whole board (${items.length} item${items.length === 1 ? '' : 's'})`;
	const scaled = shot.scale < 1 ? `, scaled to ${Math.round(shot.scale * 100)}%` : '';
	return {
		jpeg: shot.image,
		width: shot.width,
		height: shot.height,
		caption: `${what}, ${shot.width}×${shot.height} px${scaled}, ${opts.theme}`
	};
}

/**
 * A PNG of the given items (the whole board without `ids`) for the user to keep. A single HTML
 * page is shown on its own, without its title bar.
 */
export async function exportBoardImage(
	db: Db,
	board: BoardRow,
	opts: { userId: string; ids?: readonly string[]; theme: RenderTheme }
): Promise<Buffer> {
	const items = itemsToRender(listBoardItems(db, board.id), opts.ids);
	if (!items) throw new BoardOpError('some of these items no longer exist');
	const [only] = items;
	if (!only) throw new BoardOpError('the board is empty');
	if (items.length === 1 && only.type === 'html') {
		const page = getItemHtml(db, board.id, only.id);
		if (page) return (await shootPage(only, page.content, EXPORT_FORMAT, opts)).image;
	}
	return (await shootItems(db, board, items, EXPORT_FORMAT, opts)).image;
}

/** A small JPEG of an HTML item's page for zoomed-out boards; undefined when there is no such page. */
export async function pictureOfPage(
	db: Db,
	board: BoardRow,
	itemId: string,
	opts: { version?: number; theme: RenderTheme; size: PictureSize }
): Promise<Buffer | undefined> {
	const item = listBoardItems(db, board.id).find((i) => i.id === itemId);
	const page = item && getItemHtml(db, board.id, itemId, opts.version);
	if (!page) return undefined;
	const key = {
		boardId: board.id,
		itemId,
		version: page.n,
		width: item.w,
		height: item.h,
		theme: opts.theme,
		size: opts.size
	};
	return pagePicture(
		key,
		async () => (await shootPage(item, page.content, PICTURE_FORMATS[opts.size], opts)).image
	);
}

/** The items laid out as on the board. */
async function shootItems(
	db: Db,
	board: BoardRow,
	items: readonly BoardItem[],
	format: ShotFormat,
	opts: { userId: string; theme: RenderTheme }
): Promise<Shot> {
	const pages = new Map<string, string>();
	for (const item of items) {
		if (item.type !== 'html') continue;
		const page = getItemHtml(db, board.id, item.id);
		if (page) pages.set(item.id, page.content);
	}
	const images = await imageSources(db, opts.userId, board.conversation_id, items);
	const doc = boardRenderDocument(items, {
		theme: opts.theme,
		pages,
		images,
		maxSide: format.maxSide
	});
	const { width, height, scale } = doc;
	const deviceScaleFactor = format.pixelRatio(width, height);
	const image = await withRenderPage(
		{ width, height, colorScheme: opts.theme, deviceScaleFactor },
		async (page) => {
			await loadAndSettle(page, doc.html);
			return page.screenshot(format.image);
		}
	);
	return { image, width, height, scale };
}
