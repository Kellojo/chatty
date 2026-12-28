// How tall a page wants to be: agents rarely know, so a page written without a height is loaded
// in the shared headless browser and its item made tall enough to show it without scrolling.
import { createLogger } from '../logger.js';
import { isBrowserConfigured, withRenderPage, within } from '../browser/sessions.js';
import { ITEM_SIZES, htmlPageSize } from '$lib/boards/items.js';
import type { ItemSpec } from './placement.js';
import { loadAndSettle } from './screenshot.js';

const log = createLogger('page-fit');

/** Taller pages scroll inside their item. */
export const MAX_FIT_HEIGHT = 2000;
/** The height a page is laid out at first, unless its item has one already. */
export const DEFAULT_PAGE_SIZE = htmlPageSize(ITEM_SIZES.html);
/** A page that takes longer to load keeps the height it had. */
const MEASURE_MS = 10_000;
/** Pages measured at once, and how long after the first a new batch may still start. */
const BATCH = 4;
const BATCHES_MS = 15_000;

/**
 * The height that shows `html` whole at `width`, from a page's scroll height at a viewport
 * height. Never less than `start`. A page that grows along with its viewport (a 100vh hero above
 * more content) can't be fitted, and stretching it would distort it: it keeps `start`.
 */
export async function fitHeight(
	scrollHeightAt: (viewportHeight: number) => Promise<number>,
	start: number
): Promise<number> {
	const content = Math.ceil(await scrollHeightAt(start));
	if (content <= start) return start;
	const fitted = Math.min(content, Math.max(start, MAX_FIT_HEIGHT));
	const again = Math.ceil(await scrollHeightAt(fitted));
	return again > content + 1 ? start : fitted;
}

/** `html`'s fitted height at `width`; null without a browser, or when the page can't be measured. */
export async function measurePageHeight(
	html: string,
	width: number,
	start = DEFAULT_PAGE_SIZE.h
): Promise<number | null> {
	if (!isBrowserConfigured()) return null;
	const measure = withRenderPage(
		{ width: Math.round(width), height: Math.round(start), colorScheme: 'light' },
		async (page) => {
			await loadAndSettle(page, html);
			return fitHeight(async (height) => {
				await page.setViewportSize({ width: Math.round(width), height: Math.round(height) });
				return page.evaluate(() =>
					Math.max(document.documentElement.scrollHeight, document.body?.scrollHeight ?? 0)
				);
			}, Math.round(start));
		}
	).catch((e: unknown) => {
		log.warn('Could not measure a page', { error: e instanceof Error ? e.message : String(e) });
		return null;
	});
	return within(measure, MEASURE_MS, null);
}

/** The specs, with a height for the pages that came without one (where it could be measured). */
export async function fitPageSpecs(specs: readonly ItemSpec[]): Promise<ItemSpec[]> {
	const out = [...specs];
	const todo = specs.flatMap((s, i) =>
		s.type === 'html' && s.html !== undefined && s.h === undefined ? [i] : []
	);
	const deadline = Date.now() + BATCHES_MS;
	for (let at = 0; at < todo.length && Date.now() < deadline; at += BATCH) {
		await Promise.all(
			todo.slice(at, at + BATCH).map(async (i) => {
				const h = await measurePageHeight(specs[i].html!, specs[i].w ?? DEFAULT_PAGE_SIZE.w);
				if (h !== null) out[i] = { ...specs[i], h };
			})
		);
	}
	return out;
}
