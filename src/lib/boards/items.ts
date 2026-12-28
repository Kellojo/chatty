// Canvas board items: the types, their props and defaults. Shared by client and server
// (no server imports). See docs/canvas/PLAN.md §4.
import { z } from 'zod';

/** Item types the editor and the AI tools support today. The table allows a few more (later phases). */
export const ITEM_TYPES = ['note', 'text', 'image', 'html', 'frame', 'arrow'] as const;
export type BoardItemType = (typeof ITEM_TYPES)[number];

export const NOTE_COLORS = ['yellow', 'pink', 'green', 'blue', 'purple', 'gray'] as const;
export type NoteColor = (typeof NOTE_COLORS)[number];

export const TEXT_SIZES = ['s', 'm', 'l', 'xl'] as const;

const point = z.tuple([z.number().finite(), z.number().finite()]);

/** Props per type. Unknown keys are dropped on parse. */
export const ITEM_PROPS = {
	note: z.object({
		text: z.string().max(4000).default(''),
		color: z.enum(NOTE_COLORS).default('yellow')
	}),
	text: z.object({
		text: z.string().max(4000).default(''),
		size: z.enum(TEXT_SIZES).default('l')
	}),
	image: z.object({
		/** A conversation attachment (uploads, generated images). */
		attachmentId: z.string().min(1).optional(),
		/** An http(s) URL, shown through the /api/image proxy rules. */
		src: z.string().url().max(2048).optional(),
		alt: z.string().max(300).default(''),
		title: z.string().max(200).default('')
	}),
	html: z.object({
		title: z.string().max(200).default('Untitled page')
	}),
	frame: z.object({
		title: z.string().max(200).default('Frame')
	}),
	arrow: z.object({
		/** Endpoints relative to the item's x/y. Phase 1: free endpoints, no binding. */
		points: z
			.array(point)
			.min(2)
			.max(32)
			.default([
				[0, 0],
				[160, 0]
			]),
		label: z.string().max(200).default('')
	})
} satisfies Record<BoardItemType, z.ZodType>;

export type ItemProps<T extends BoardItemType> = z.infer<(typeof ITEM_PROPS)[T]>;

/**
 * What an html item's box holds besides the page (HtmlItem.svelte): its title bar and a 1px
 * border all around. Agents give and read the page's own size; items store the whole box.
 */
export const HTML_TITLE_BAR = 34;
const HTML_CHROME = { w: 2, h: HTML_TITLE_BAR + 2 };

/** The box an html item needs to show a page of this size. */
export function htmlBoxSize(page: { w: number; h: number }): { w: number; h: number } {
	return { w: page.w + HTML_CHROME.w, h: page.h + HTML_CHROME.h };
}

/** The page's own size inside an html item's box. */
export function htmlPageSize(box: { w: number; h: number }): { w: number; h: number } {
	return { w: Math.max(1, box.w - HTML_CHROME.w), h: Math.max(1, box.h - HTML_CHROME.h) };
}

/** Default size per type, and the smallest size a resize may reach. */
export const ITEM_SIZES: Record<
	BoardItemType,
	{ w: number; h: number; minW: number; minH: number }
> = {
	note: { w: 200, h: 150, minW: 100, minH: 80 },
	text: { w: 360, h: 48, minW: 60, minH: 24 },
	image: { w: 320, h: 240, minW: 60, minH: 60 },
	html: { ...htmlBoxSize({ w: 390, h: 640 }), minW: 200, minH: 160 },
	frame: { w: 720, h: 480, minW: 160, minH: 120 },
	arrow: { w: 160, h: 1, minW: 1, minH: 1 }
};

/** Validates and fills defaults for a type's props; throws a ZodError on bad input. */
export function parseItemProps<T extends BoardItemType>(type: T, props: unknown): ItemProps<T> {
	return ITEM_PROPS[type].parse(props ?? {}) as ItemProps<T>;
}

export function isItemType(t: unknown): t is BoardItemType {
	return typeof t === 'string' && (ITEM_TYPES as readonly string[]).includes(t);
}

/** A board item as the API and the board.updated event carry it (never HTML content). */
export interface BoardItem {
	id: string;
	type: BoardItemType;
	parentId: string | null;
	x: number;
	y: number;
	w: number;
	h: number;
	rotation: number;
	z: number;
	props: Record<string, unknown>;
	/** HTML items: the version shown, and how many exist. */
	html: { versionId: string; n: number; summary: string | null; count: number } | null;
	createdBy: 'user' | 'ai';
	/** Set while the item still carries an AI change the user hasn't touched. */
	aiTurnId: string | null;
	version: number;
	updatedAt: number;
}

export interface BoardSnapshot {
	id: string;
	conversationId: string;
	version: number;
	preset: string;
	items: BoardItem[];
}

/** A short human label for an item (chips, prompts, toasts). */
export function itemLabel(item: Pick<BoardItem, 'type' | 'props'>): string {
	const p = item.props as Record<string, unknown>;
	const raw =
		(typeof p.title === 'string' && p.title) ||
		(typeof p.text === 'string' && p.text) ||
		(typeof p.label === 'string' && p.label) ||
		(typeof p.alt === 'string' && p.alt) ||
		'';
	const line = raw.split('\n')[0].trim();
	if (!line) return item.type === 'note' ? 'Empty note' : item.type;
	return line.length > 40 ? line.slice(0, 39) + '…' : line;
}
