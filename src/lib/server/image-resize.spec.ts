import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { requestedWidth, shrinkImage } from './image-resize.js';

const jpeg = (width: number, height: number, orientation = 1) =>
	sharp({ create: { width, height, channels: 3, background: 'teal' } })
		.withMetadata({ orientation })
		.jpeg()
		.toBuffer();
const sizeOf = async (image: Buffer | null) => {
	const { width, height, format } = await sharp(image!).metadata();
	return { width, height, format };
};

describe('shrinkImage', () => {
	it('scales wide images down', async () => {
		expect(await sizeOf(await shrinkImage(await jpeg(1920, 1280), 480))).toEqual({
			width: 480,
			height: 320,
			format: 'webp'
		});
	});

	it('keeps photos upright that are stored on their side', async () => {
		expect(await sizeOf(await shrinkImage(await jpeg(1600, 800, 6), 480))).toMatchObject({
			width: 480,
			height: 960
		});
	});

	it('leaves small and unreadable images to the original', async () => {
		expect(await shrinkImage(await jpeg(300, 200), 480)).toBeNull();
		expect(await shrinkImage(Buffer.from('not an image'), 480)).toBeNull();
	});
});

describe('requestedWidth', () => {
	it('only takes the fixed widths', () => {
		expect(requestedWidth(new URL('http://x/?w=480'))).toBe(480);
		expect(requestedWidth(new URL('http://x/?w=481'))).toBeNull();
		expect(requestedWidth(new URL('http://x/'))).toBeNull();
	});
});
