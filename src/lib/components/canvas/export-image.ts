// Pictures of the board for the user: rendered by the server (POST /api/boards/[id]/image), then
// saved as a file or put on the clipboard.
import type { BoardItem } from '$lib/boards/items.js';
import { imageSrc } from './create.js';

/** Writing images needs a secure context (https or localhost) and a recent browser. */
export const canCopyImages = (): boolean =>
	typeof ClipboardItem !== 'undefined' && !!navigator.clipboard?.write;

async function blobOf(res: Response): Promise<Blob> {
	if (res.ok) return res.blob();
	const body = (await res.json().catch(() => null)) as { message?: string } | null;
	throw new Error(body?.message ?? `HTTP ${res.status}`);
}

/** A PNG of the given items (frames with their contents), or of the whole board without `ids`. */
export async function renderImage(
	boardId: string,
	theme: 'light' | 'dark',
	ids?: readonly string[]
): Promise<Blob> {
	return blobOf(
		await fetch(`/api/boards/${encodeURIComponent(boardId)}/image`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ theme, items: ids })
		})
	);
}

/** An image item's own file, at its full size. */
export async function originalImage(conversationId: string, item: BoardItem): Promise<Blob> {
	const src = imageSrc(conversationId, item.props);
	if (!src) throw new Error('the image is unavailable');
	return blobOf(await fetch(src));
}

/** Clipboards only take PNG. */
async function toPng(blob: Blob): Promise<Blob> {
	if (blob.type === 'image/png') return blob;
	const bitmap = await createImageBitmap(blob);
	const canvas = document.createElement('canvas');
	canvas.width = bitmap.width;
	canvas.height = bitmap.height;
	canvas.getContext('2d')!.drawImage(bitmap, 0, 0);
	bitmap.close();
	return new Promise((resolve, reject) =>
		canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("couldn't convert it"))), 'image/png')
	);
}

/**
 * Copies an image that is still being made. The clipboard is given the promise right away:
 * browsers only allow the write during the click, not once the image has arrived.
 */
export async function copyImage(image: Promise<Blob>): Promise<void> {
	const png = image.then(toPng);
	try {
		await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
	} catch (e) {
		await png; // When making the image failed, that says more than the clipboard's error.
		throw e;
	}
}

const EXTENSIONS: Record<string, string> = {
	'image/png': 'png',
	'image/jpeg': 'jpg',
	'image/webp': 'webp',
	'image/gif': 'gif',
	'image/avif': 'avif',
	'image/svg+xml': 'svg',
	'text/html': 'html'
};

/** A file name for `label` with the extension the content needs ("Sign up: v2" → "Sign up v2.png"). */
export function fileName(label: string, type: string): string {
	const base = label
		// eslint-disable-next-line no-control-regex -- not allowed in Windows file names
		.replace(/[\\/:*?"<>|\u0000-\u001f…]+/g, ' ')
		.replace(/\s+/g, ' ')
		.replace(/^[. ]+|[. ]+$/g, '');
	const ext = EXTENSIONS[type.split(';')[0]];
	if (!ext) return base || 'canvas';
	return `${base.replace(/\.(png|jpe?g|webp|gif|avif|svg|html?)$/i, '') || 'canvas'}.${ext}`;
}

export function saveFile(blob: Blob, label: string): void {
	const url = URL.createObjectURL(blob);
	const link = document.createElement('a');
	link.href = url;
	link.download = fileName(label, blob.type);
	link.click();
	setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
