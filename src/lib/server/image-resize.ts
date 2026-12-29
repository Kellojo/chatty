// Smaller copies of images for low-memory devices (see $lib/boards/image-widths.ts).
import { IMAGE_WIDTHS, type ImageWidth } from '$lib/boards/image-widths.js';
import { createLogger } from './logger.js';

const log = createLogger('image-resize');

/** The width asked for with `?w=`; null unless it is one of the fixed ones. */
export function requestedWidth(url: URL): ImageWidth | null {
	const w = Number(url.searchParams.get('w'));
	return Object.values(IMAGE_WIDTHS).find((width) => width === w) ?? null;
}

/**
 * `image` (its bytes or a file's path) as a WebP at most `width` px wide. Null when the original
 * should be sent instead: it is animated, no wider than that, or can't be read.
 */
export async function shrinkImage(
	image: Buffer | string,
	width: ImageWidth
): Promise<Buffer | null> {
	try {
		// A native module, loaded on first use: without its binary only this fails.
		const sharp = (await import('sharp')).default;
		const source = sharp(image);
		const meta = await source.metadata();
		if ((meta.pages ?? 1) > 1 || meta.autoOrient.width <= width) return null;
		return await source.autoOrient().resize({ width }).webp({ quality: 80 }).toBuffer();
	} catch (e) {
		log.warn('Could not shrink an image', { error: e instanceof Error ? e.message : String(e) });
		return null;
	}
}
