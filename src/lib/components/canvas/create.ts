// Building new items: ids, the add op each tool places, images (upload + natural size) and
// pasted text. No state; the canvas runs the ops through the history.
import type { ImageWidth } from '$lib/boards/image-widths.js';
import { ITEM_SIZES, NOTE_COLORS, type BoardItemType, type NoteColor } from '$lib/boards/items.js';
import type { AddOp } from '$lib/boards/ops.js';

/** A client-chosen item id ("n3f9a1c2b"), unique enough per board. */
export function newItemId(type: BoardItemType): string {
	const rand =
		typeof crypto !== 'undefined' && 'randomUUID' in crypto
			? crypto.randomUUID().replace(/-/g, '').slice(0, 10)
			: Math.random().toString(36).slice(2, 12);
	return `${type[0]}${rand}`;
}

/** Note colours cycle so neighbouring new notes differ. */
export function nextNoteColor(count: number): NoteColor {
	return NOTE_COLORS[count % 4];
}

/** The add op for placing a `type` item centred on board point `at` (frames: top left at `at`). */
export function placeItemOp(
	type: Exclude<BoardItemType, 'arrow' | 'image'>,
	at: { x: number; y: number },
	opts: { parentId?: string | null; noteCount?: number } = {}
): AddOp {
	const size = ITEM_SIZES[type];
	const x = Math.round(type === 'frame' ? at.x : at.x - size.w / 2);
	const y = Math.round(type === 'frame' ? at.y : at.y - size.h / 2);
	const props: Record<string, unknown> =
		type === 'note'
			? { text: '', color: nextNoteColor(opts.noteCount ?? 0) }
			: type === 'text'
				? { text: 'Heading', size: 'l' }
				: type === 'frame'
					? { title: 'Frame' }
					: { title: 'Untitled page' };
	return {
		op: 'add',
		id: newItemId(type),
		type,
		x,
		y,
		w: size.w,
		h: size.h,
		parentId: type === 'frame' ? null : (opts.parentId ?? null),
		props
	};
}

/** The URL an image item shows: at full size, or a copy at most `width` px wide. */
export function imageSrc(
	conversationId: string,
	props: Record<string, unknown>,
	width?: ImageWidth
): string | null {
	if (typeof props.attachmentId === 'string' && props.attachmentId)
		return `/api/conversations/${conversationId}/attachments/${encodeURIComponent(props.attachmentId)}${width ? `?w=${width}` : ''}`;
	if (typeof props.src === 'string' && /^https?:\/\//i.test(props.src))
		return `/api/image?url=${encodeURIComponent(props.src)}${width ? `&w=${width}` : ''}`;
	return null;
}

/** An image's natural size, scaled to at most `max` px wide/high (default size if unreadable). */
export async function imageSize(file: Blob, max = 360): Promise<{ w: number; h: number }> {
	const fallback = { w: ITEM_SIZES.image.w, h: ITEM_SIZES.image.h };
	try {
		const bmp = await createImageBitmap(file);
		const { width, height } = bmp;
		bmp.close();
		if (!width || !height) return fallback;
		const k = Math.min(1, max / Math.max(width, height));
		return {
			w: Math.max(ITEM_SIZES.image.minW, Math.round(width * k)),
			h: Math.max(ITEM_SIZES.image.minH, Math.round(height * k))
		};
	} catch {
		return fallback;
	}
}

/** Uploads a file as a conversation attachment; returns its id. */
export async function uploadAttachment(conversationId: string, file: File): Promise<string> {
	const form = new FormData();
	form.append('file', file, file.name || 'pasted-image.png');
	const res = await fetch(`/api/conversations/${conversationId}/attachments`, {
		method: 'POST',
		body: form
	});
	if (!res.ok) {
		let message = `HTTP ${res.status}`;
		try {
			message = ((await res.json()) as { message?: string }).message ?? message;
		} catch {
			// Not JSON.
		}
		throw new Error(message);
	}
	const body = (await res.json()) as { attachment: { id: string } };
	return body.attachment.id;
}

/** Text pasted onto the board becomes a note sized roughly to it. */
export function textNoteOp(text: string, at: { x: number; y: number }, noteCount: number): AddOp {
	const op = placeItemOp('note', at, { noteCount });
	const trimmed = text.trim().slice(0, 4000);
	const lines = Math.ceil(trimmed.length / 26) + trimmed.split('\n').length - 1;
	op.h = Math.min(480, Math.max(ITEM_SIZES.note.h, 40 + lines * 21));
	op.props = { ...op.props, text: trimmed };
	return op;
}
