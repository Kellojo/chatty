// Removes what cameras write into photos (GPS position, device, time) before they're stored.

// Not TIFF: camera raw files (DNG) are TIFFs too, and re-encoding would ruin them.
const CLEANED_FORMATS = new Set(['jpeg', 'png', 'webp', 'gif', 'heif']);

const EXIF_PREFIX = Buffer.from('Exif\0\0');
/** The prefix and the TIFF header after it. Followed by zeros, they are a valid, empty EXIF block. */
const EXIF_HEADER_BYTES = EXIF_PREFIX.length + 8;

/**
 * `bytes` without EXIF, XMP and IPTC metadata. Files that aren't images or carry none are returned
 * as they are. Throws when an image has metadata that can't be removed.
 */
export async function stripImageMetadata(bytes: Buffer): Promise<Buffer> {
	// A native module, loaded on first use.
	const sharp = (await import('sharp')).default;
	const meta = await sharp(bytes)
		.metadata()
		.catch(() => null);
	if (!meta || !CLEANED_FORMATS.has(meta.format)) return bytes;
	const blocks = [meta.exif, meta.xmp, meta.iptc].filter((block) => block !== undefined);
	if (blocks.length === 0) return bytes;

	try {
		const animated = (meta.pages ?? 1) > 1 && (meta.format === 'webp' || meta.format === 'gif');
		let image = sharp(bytes, { animated, failOn: 'none' });
		// The orientation is part of the EXIF data, so turn the pixels instead.
		if (!animated) image = image.autoOrient();
		// Re-encoding in the same format; sharp leaves metadata out by default.
		if (meta.format === 'jpeg') image = image.jpeg({ quality: 92 });
		else if (meta.format === 'webp') image = image.webp({ quality: 92 });
		else if (meta.format === 'heif') image = image.avif({ quality: 80 });
		return await image.toBuffer();
	} catch {
		// E.g. HEIC, which sharp can't decode. It keeps its orientation outside the EXIF data.
		return blankBlocks(bytes, blocks);
	}
}

/**
 * A copy of `bytes` with the contents of every occurrence of `blocks` zeroed, so no offsets in the
 * file move.
 */
function blankBlocks(bytes: Buffer, blocks: Buffer[]): Buffer {
	const out = Buffer.from(bytes);
	for (const block of blocks) {
		const isExif = block.subarray(0, EXIF_PREFIX.length).equals(EXIF_PREFIX);
		const keep = isExif ? EXIF_HEADER_BYTES : 0;
		let at = block.length > 0 ? out.indexOf(block) : -1;
		if (at === -1) throw new Error('Could not locate the image metadata');
		for (; at !== -1; at = out.indexOf(block, at + block.length)) {
			out.fill(0, at + keep, at + block.length);
		}
	}
	return out;
}
