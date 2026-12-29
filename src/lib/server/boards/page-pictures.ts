// Small pictures of HTML pages, which touch devices show in place of the live pages until a
// board is zoomed in close (many live pages use more memory than iOS gives a tab). Rendered in the shared
// headless browser and kept in memory: a page version doesn't change, and browsers cache them too.
import type { RenderTheme } from './render.js';

/** Pictures rendered at once: opening an overview asks for all of a board's pages together. */
const MAX_RENDERS = 3;
const MAX_CACHE_BYTES = 32 * 1024 * 1024;

const cache = new Map<string, Buffer>();
let cachedBytes = 0;
const pending = new Map<string, Promise<Buffer>>();
let running = 0;
const waiting: Array<() => void> = [];

export type PictureSize = 'small' | 'large';

export interface PictureKey {
	boardId: string;
	itemId: string;
	version: number;
	width: number;
	height: number;
	theme: RenderTheme;
	size: PictureSize;
}

async function limited<T>(fn: () => Promise<T>): Promise<T> {
	// A finished render hands its slot to the next in line.
	if (running >= MAX_RENDERS) await new Promise<void>((resolve) => waiting.push(resolve));
	else running++;
	try {
		return await fn();
	} finally {
		const next = waiting.shift();
		if (next) next();
		else running--;
	}
}

function remember(id: string, image: Buffer): void {
	cache.set(id, image);
	cachedBytes += image.length;
	for (const [oldest, old] of cache) {
		if (cachedBytes <= MAX_CACHE_BYTES) break;
		cache.delete(oldest);
		cachedBytes -= old.length;
	}
}

/** The picture for `key`, made with `render` unless it is cached or already being made. */
export function pagePicture(key: PictureKey, render: () => Promise<Buffer>): Promise<Buffer> {
	const id = JSON.stringify([
		key.boardId,
		key.itemId,
		key.version,
		key.width,
		key.height,
		key.theme,
		key.size
	]);
	const cached = cache.get(id);
	if (cached) {
		// Last used goes last.
		cache.delete(id);
		cache.set(id, cached);
		return Promise.resolve(cached);
	}
	let picture = pending.get(id);
	if (!picture) {
		picture = limited(render)
			.then((image) => {
				remember(id, image);
				return image;
			})
			.finally(() => pending.delete(id));
		pending.set(id, picture);
	}
	return picture;
}
