// Copying board items: the clipboard format (items plus their text, for pasting elsewhere) and
// the ops that add copies, for paste and duplicate. Works across boards: pages and uploaded
// images are fetched from the board they were copied from.
import { z } from 'zod';
import { ITEM_TYPES, itemLabel, type BoardItem } from '$lib/boards/items.js';
import { itemIdSchema, type AddOp } from '$lib/boards/ops.js';
import { imageSrc, newItemId, uploadAttachment } from './create.js';

const MIME = 'application/x-chatty-board-items';

const finite = z.number().finite();
/** What a copy needs of an item; ops are validated again when they are saved. */
const copiedSchema = z.object({
	boardId: z.string().min(1),
	conversationId: z.string().min(1),
	items: z
		.array(
			z.object({
				id: itemIdSchema,
				type: z.enum(ITEM_TYPES),
				parentId: itemIdSchema.nullable(),
				x: finite,
				y: finite,
				w: finite,
				h: finite,
				rotation: finite,
				props: z.record(z.string(), z.unknown()),
				html: z.object({ n: z.number().int() }).nullable()
			})
		)
		.min(1)
});
export type CopiedItems = z.infer<typeof copiedSchema>;
export type CopiedItem = CopiedItems['items'][number];

/** This tab's last copy: the menu's Paste can't read custom clipboard formats. */
let last: { copied: CopiedItems; text: string } | null = null;

export function writeItems(data: DataTransfer, copied: CopiedItems): void {
	const text = copied.items
		.map((i) => (typeof i.props.text === 'string' && i.props.text) || itemLabel(i))
		.join('\n\n');
	data.setData(MIME, JSON.stringify(copied));
	data.setData('text/plain', text);
	last = { copied, text };
}

/** The board items in a paste, if any (another site could have put anything there). */
export function readItems(data: DataTransfer | null): CopiedItems | null {
	const raw = data?.getData(MIME);
	if (!raw) return null;
	try {
		return copiedSchema.safeParse(JSON.parse(raw)).data ?? null;
	} catch {
		return null;
	}
}

/** This tab's last copied items, if the clipboard (`text`, when readable) still holds them. */
export function lastCopied(text?: string): CopiedItems | null {
	// Clipboards may change line ends.
	const same = (a: string, b: string) => a.replace(/\r\n/g, '\n') === b.replace(/\r\n/g, '\n');
	return last && (text === undefined || same(text, last.text)) ? last.copied : null;
}

/** `items` plus everything inside the frames among them. */
export function withContents(items: readonly BoardItem[], all: readonly BoardItem[]): BoardItem[] {
	const ids = new Set(items.map((i) => i.id));
	return all.filter((i) => ids.has(i.id) || (i.parentId !== null && ids.has(i.parentId)));
}

/** Where a page item's current version is served. */
export const pageUrl = (boardId: string, item: Pick<CopiedItem, 'id' | 'html'>): string =>
	`/api/boards/${encodeURIComponent(boardId)}/items/${encodeURIComponent(item.id)}/html?v=${item.html?.n ?? 1}`;

export async function pageHtml(
	boardId: string,
	item: Pick<CopiedItem, 'id' | 'html'>
): Promise<string> {
	const res = await fetch(pageUrl(boardId, item));
	if (!res.ok) throw new Error('the page is no longer available');
	return res.text();
}

/** An image's props for another conversation: uploads belong to one, so they are uploaded again. */
async function imageProps(item: CopiedItem, from: string, to: string) {
	const src = imageSrc(from, item.props);
	if (from === to || !item.props.attachmentId || !src) return item.props;
	const res = await fetch(src);
	if (!res.ok) throw new Error('the image is no longer available');
	const blob = await res.blob();
	const file = new File([blob], String(item.props.title || 'image'), { type: blob.type });
	return { ...item.props, attachmentId: await uploadAttachment(to, file) };
}

/**
 * The ops that add a copy of every item, moved by `dx`/`dy`, and the copies' ids by original id.
 * A copy stays in its frame's copy; for the rest `parentOf` picks the frame.
 */
export async function copyOps(
	{ boardId, conversationId, items }: CopiedItems,
	to: {
		conversationId: string;
		dx: number;
		dy: number;
		parentOf: (item: CopiedItem, x: number, y: number) => string | null;
	}
): Promise<{ ops: AddOp[]; ids: Map<string, string> }> {
	const ids = new Map(items.map((i) => [i.id, newItemId(i.type)]));
	const ops = await Promise.all(
		items.map(async (it): Promise<AddOp> => {
			const x = Math.round(it.x + to.dx);
			const y = Math.round(it.y + to.dy);
			return {
				op: 'add',
				id: ids.get(it.id)!,
				type: it.type,
				x,
				y,
				w: it.w,
				h: it.h,
				rotation: it.rotation,
				parentId:
					it.type === 'frame'
						? null
						: ((it.parentId && ids.get(it.parentId)) ?? to.parentOf(it, x, y)),
				props:
					it.type === 'image'
						? await imageProps(it, conversationId, to.conversationId)
						: { ...it.props },
				...(it.type === 'html' ? { html: await pageHtml(boardId, it) } : {})
			};
		})
	);
	// Frames first, so copied children can name their copied frame.
	ops.sort((a, b) => Number(b.type === 'frame') - Number(a.type === 'frame'));
	return { ops, ids };
}
