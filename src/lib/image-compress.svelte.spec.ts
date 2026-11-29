import { describe, expect, it } from 'vitest';
import { compressImage, MAX_IMAGE_DIMENSION } from './image-compress.js';

/** A noisy image (so it doesn't compress to nothing) of the given size and type. */
async function makeImage(w: number, h: number, type = 'image/png', name = 'photo.png') {
	const canvas = document.createElement('canvas');
	canvas.width = w;
	canvas.height = h;
	const ctx = canvas.getContext('2d')!;
	const data = ctx.createImageData(w, h);
	for (let i = 0; i < data.data.length; i++) data.data[i] = (i * 2654435761) >>> 24;
	ctx.putImageData(data, 0, 0);
	const blob = await new Promise<Blob>((r) => canvas.toBlob((b) => r(b!), type, 1));
	return new File([blob], name, { type });
}

async function dimensions(file: File) {
	const bitmap = await createImageBitmap(file);
	const size = { width: bitmap.width, height: bitmap.height };
	bitmap.close();
	return size;
}

describe('compressImage', () => {
	it('scales a large photo down to a JPEG', async () => {
		const original = await makeImage(4000, 3000, 'image/jpeg', 'IMG_0001.JPG');
		const out = await compressImage(original);
		expect(out.type).toBe('image/jpeg');
		expect(out.name).toBe('IMG_0001.jpg');
		expect(out.size).toBeLessThan(original.size);
		expect(await dimensions(out)).toEqual({ width: MAX_IMAGE_DIMENSION, height: 1536 });
	});

	it('converts a big PNG screenshot to JPEG', async () => {
		const original = await makeImage(2500, 1200);
		const out = await compressImage(original);
		expect(out.type).toBe('image/jpeg');
		expect(out.name).toBe('photo.jpg');
		expect(out.size).toBeLessThan(original.size);
	});

	it('leaves small images untouched', async () => {
		const original = await makeImage(200, 100);
		expect(await compressImage(original)).toBe(original);
	});

	it('leaves non-images and GIFs alone', async () => {
		const text = new File(['hello'], 'a.txt', { type: 'text/plain' });
		const gif = new File([new Uint8Array(2_000_000)], 'a.gif', { type: 'image/gif' });
		expect(await compressImage(text)).toBe(text);
		expect(await compressImage(gif)).toBe(gif);
	});

	it('falls back to the original when the image cannot be decoded', async () => {
		const broken = new File([new Uint8Array(2_000_000)], 'a.heic', { type: 'image/heic' });
		expect(await compressImage(broken)).toBe(broken);
	});
});
