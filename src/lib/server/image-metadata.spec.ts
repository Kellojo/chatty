import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { stripImageMetadata } from './image-metadata.js';

const XMP =
	'<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description xmlns:exif="http://ns.adobe.com/exif/1.0/" exif:GPSLatitude="48,12.5N"/></rdf:RDF></x:xmpmeta>';

/** A 64x64 HEIC with a camera make and a position in its EXIF and XMP data. */
const HEIC =
	'AAAAHGZ0eXBoZWljAAAAAG1pZjFoZWljbWlhZgAAAeFtZXRhAAAAAAAAACFoZGxyAAAAAAAAAABwaWN0AAAAAAAAAAAAAAAAAAAAAEZpbG9jAAAAAERAAAMAAQAAAAACBQABAAAAAAAAABwAAgAAAAACIQABAAAAAAAAAKIAAwAAAAACwwABAAAAAAAAAE4AAABiaWluZgAAAAAAAwAAABVpbmZlAgAAAAABAABodmMxAAAAABVpbmZlAgAAAQACAABFeGlmAAAAACppbmZlAgAAAQADAABtaW1lAGFwcGxpY2F0aW9uL3JkZit4bWwAAAAAAA5waXRtAAAAAAABAAAA1mlwcnAAAAC3aXBjbwAAAHhodmNDAQNwAAAAkAAAAAAAHvAA/P34+AAADwNgAAEAGEABDAH//wNwAAADAJAAAAMAAAMAHroCQGEAAQArQgEBA3AAAAMAkAAAAwAAAwAeoCCBBZbqSSmubgIaDAgAAAMAyAAAAwAIQGIAAQAHRAHBcrAiQAAAABNjb2xybmNseAABAA0ABoAAAAAUaXNwZQAAAAAAAABAAAAAQAAAABBwaXhpAAAAAAMICAgAAAAXaXBtYQAAAAAAAAABAAEEgQIDBAAAAChpcmVmAAAAAAAAAA5jZHNjAAIAAQABAAAADmNkc2MAAwABAAEAAAEUbWRhdAAAABgoAa8TgOaocNP//VxRX+pWr/0/rrSeb98AAAAGRXhpZgAATU0AKgAAAAgAAgEPAAIAAAALAAAAJoglAAQAAAABAAAAMgAAAABQaG9uZU1ha2VyAAAABAABAAIAAAACTgAAAAACAAUAAAADAAAAaAADAAIAAAACRQAAAAAEAAUAAAADAAAAgAAAAAAAAAAwAAAAAQAAAAwAAAABAAAAHgAAAAEAAAAQAAAAAQAAABYAAAABAAAACgAAAAE8eDp4bXBtZXRhIHhtbG5zOng9ImFkb2JlOm5zOm1ldGEvIj48YSBleGlmOkdQU0xhdGl0dWRlPSI0OCwxMk4iLz48L3g6eG1wbWV0YT4=';

const photo = (orientation = 1) =>
	sharp({ create: { width: 60, height: 40, channels: 3, background: 'teal' } })
		.withMetadata({ orientation })
		.withExifMerge({
			IFD0: { Make: 'PhoneMaker' },
			IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '48/1 12/1 30/1' }
		})
		.withXmp(XMP);

describe('stripImageMetadata', () => {
	it.each(['jpeg', 'png', 'webp', 'avif'] as const)(
		'removes the metadata of a %s',
		async (type) => {
			const original = await photo().toFormat(type).toBuffer();
			const before = await sharp(original).metadata();
			expect(before.exif?.includes('PhoneMaker')).toBe(true);
			expect(before.xmp?.includes('GPSLatitude')).toBe(true);

			const out = await stripImageMetadata(original);
			const after = await sharp(out).metadata();
			expect(after).toMatchObject({ format: before.format, width: 60, height: 40 });
			expect(after.exif).toBeUndefined();
			expect(after.xmp).toBeUndefined();
			expect(out.includes('PhoneMaker')).toBe(false);
			expect(out.includes('GPSLatitude')).toBe(false);
		}
	);

	it('keeps photos upright that are stored on their side', async () => {
		const out = await stripImageMetadata(await photo(6).jpeg().toBuffer());
		const after = await sharp(out).metadata();
		expect(after).toMatchObject({ width: 40, height: 60 });
		expect(after.orientation).toBeUndefined();
	});

	it('keeps animations', async () => {
		const frame = (background: string) =>
			sharp({ create: { width: 20, height: 20, channels: 3, background } })
				.png()
				.toBuffer();
		const original = await sharp([await frame('red'), await frame('blue')], {
			join: { animated: true }
		})
			.withXmp(XMP)
			.webp()
			.toBuffer();
		expect((await sharp(original).metadata()).xmp).toBeDefined();
		const after = await sharp(await stripImageMetadata(original)).metadata();
		expect(after.pages).toBe(2);
		expect(after.xmp).toBeUndefined();
	});

	it('blanks the metadata of a HEIC, which cannot be re-encoded', async () => {
		const original = Buffer.from(HEIC, 'base64');
		await expect(sharp(original).toBuffer()).rejects.toThrow();
		expect(original.includes('PhoneMaker')).toBe(true);
		expect(original.includes('GPSLatitude')).toBe(true);

		const out = await stripImageMetadata(original);
		expect(out.length).toBe(original.length);
		expect(await sharp(out).metadata()).toMatchObject({ format: 'heif', width: 64, height: 64 });
		expect(out.includes('PhoneMaker')).toBe(false);
		expect(out.includes('GPSLatitude')).toBe(false);
	});

	it('returns images without metadata and other files untouched', async () => {
		const plain = await sharp({
			create: { width: 10, height: 10, channels: 3, background: 'teal' }
		})
			.jpeg()
			.toBuffer();
		const text = Buffer.from('not an image');
		expect(await stripImageMetadata(plain)).toBe(plain);
		expect(await stripImageMetadata(text)).toBe(text);
	});
});
