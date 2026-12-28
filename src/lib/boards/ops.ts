// Board ops: the only way a board changes, for user edits (PATCH from the canvas) and AI tool
// calls alike. Validated here, applied by the server's applyOps. Shared by client and server.
import { z } from 'zod';
import { ITEM_TYPES } from './items.js';

const finite = z.number().finite();
/** Board coordinates are clamped to a generous square so a bad value can't lose an item. */
const coord = finite.min(-1_000_000).max(1_000_000);
const size = finite.min(1).max(100_000);

/** Ids are chosen by the client or the model ("n1", "variantB"…), unique per board. */
export const itemIdSchema = z
	.string()
	.min(1)
	.max(64)
	.regex(/^[A-Za-z0-9_-]+$/, 'ids may contain letters, digits, - and _ only');

export const MAX_HTML_BYTES = 512 * 1024;
export const MAX_ITEMS_PER_BOARD = 2000;
export const MAX_OPS_PER_CALL = 200;

export const addOpSchema = z.object({
	op: z.literal('add'),
	id: itemIdSchema.optional(),
	type: z.enum(ITEM_TYPES),
	x: coord,
	y: coord,
	w: size.optional(),
	h: size.optional(),
	rotation: finite.optional(),
	parentId: itemIdSchema.nullable().optional(),
	props: z.record(z.string(), z.unknown()).optional(),
	/** HTML items: the first version. */
	html: z.string().max(MAX_HTML_BYTES).optional(),
	summary: z.string().max(200).optional()
});

export const updateOpSchema = z.object({
	op: z.literal('update'),
	id: itemIdSchema,
	x: coord.optional(),
	y: coord.optional(),
	w: size.optional(),
	h: size.optional(),
	rotation: finite.optional(),
	/** null takes the item out of its frame. */
	parentId: itemIdSchema.nullable().optional(),
	/** Merged into the existing props (then validated as a whole). */
	props: z.record(z.string(), z.unknown()).optional(),
	/** "front" puts the item on top, "back" below everything. */
	order: z.enum(['front', 'back']).optional(),
	/** The exact stacking position: undoes an `order`. */
	z: z.number().int().optional()
});

export const setHtmlOpSchema = z.object({
	op: z.literal('setHtml'),
	id: itemIdSchema,
	html: z.string().min(1).max(MAX_HTML_BYTES),
	summary: z.string().max(200).optional()
});

/** Show an earlier version again: appends a copy as the newest one. */
export const selectVersionOpSchema = z.object({
	op: z.literal('selectVersion'),
	id: itemIdSchema,
	n: z.number().int().min(1)
});

export const deleteOpSchema = z.object({
	op: z.literal('delete'),
	id: itemIdSchema,
	/** Frames: also delete the items inside (otherwise they are taken out of it). */
	withChildren: z.boolean().optional()
});

/** Brings back a deleted item (undo of a delete). */
export const restoreOpSchema = z.object({
	op: z.literal('restore'),
	id: itemIdSchema
});

export const boardOpSchema = z.discriminatedUnion('op', [
	addOpSchema,
	updateOpSchema,
	setHtmlOpSchema,
	selectVersionOpSchema,
	deleteOpSchema,
	restoreOpSchema
]);
export type BoardOp = z.infer<typeof boardOpSchema>;
export type AddOp = z.infer<typeof addOpSchema>;
export type UpdateOp = z.infer<typeof updateOpSchema>;

export const boardOpsSchema = z.array(boardOpSchema).min(1).max(MAX_OPS_PER_CALL);
