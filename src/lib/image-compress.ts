// Shrinks photos before they're uploaded. Pictures straight off a phone are
// often 12+ MP and several MB, far more than a model needs to read them, so
// they're scaled down and re-encoded as JPEG in the browser first.

/** Longest side, in pixels, an attached image is scaled down to. */
export const MAX_IMAGE_DIMENSION = 2048;
/** Images within the size limits and at most this many bytes are sent untouched. */
export const MAX_UNTOUCHED_BYTES = 1024 * 1024;
const JPEG_QUALITY = 0.85;

// Still formats only: re-encoding a GIF (or an animated WebP) would drop its animation.
const REENCODABLE = new Set([
	'image/jpeg',
	'image/png',
	'image/heic',
	'image/heif',
	'image/avif',
	'image/bmp'
]);

/**
 * Returns a smaller JPEG version of a large image, or the file itself when it
 * isn't an image, is already small enough, or can't be decoded here.
 */
export async function compressImage(file: File): Promise<File> {
	if (!REENCODABLE.has(file.type)) return file;
	let bitmap: ImageBitmap;
	try {
		bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
	} catch {
		return file; // e.g. HEIC in a browser that can't decode it; the server takes it as is.
	}
	try {
		const scale = Math.min(1, MAX_IMAGE_DIMENSION / Math.max(bitmap.width, bitmap.height));
		if (scale === 1 && file.size <= MAX_UNTOUCHED_BYTES) return file;

		const canvas = document.createElement('canvas');
		canvas.width = Math.max(1, Math.round(bitmap.width * scale));
		canvas.height = Math.max(1, Math.round(bitmap.height * scale));
		const ctx = canvas.getContext('2d');
		if (!ctx) return file;
		// JPEG has no alpha; put transparent areas on white rather than black.
		ctx.fillStyle = '#fff';
		ctx.fillRect(0, 0, canvas.width, canvas.height);
		ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

		const blob = await new Promise<Blob | null>((resolve) =>
			canvas.toBlob(resolve, 'image/jpeg', JPEG_QUALITY)
		);
		if (!blob || blob.size >= file.size) return file;
		const name = file.name.replace(/\.[^./]*$/, '') + '.jpg';
		return new File([blob], name, { type: 'image/jpeg', lastModified: file.lastModified });
	} finally {
		bitmap.close();
	}
}
