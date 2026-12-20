// Builtin MCP server "board": the canvas tools for the conversation's own board
// (docs/canvas/PLAN.md §6.1). Every tool is prefixed `canvas_` so none collides with the
// separately connected whiteboard app's tools (get_board, add_elements…, see §2.1).
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { getDb } from '../../db/index.js';
import { ITEM_TYPES, NOTE_COLORS, TEXT_SIZES, type BoardItem } from '$lib/boards/items.js';
import {
	boardOpSchema,
	itemIdSchema,
	MAX_HTML_BYTES,
	MAX_OPS_PER_CALL,
	type BoardOp,
	type UpdateOp
} from '$lib/boards/ops.js';
import { arrange, boundsOf, growToFit } from '$lib/boards/geometry.js';
import {
	getBoardByConversation,
	ensureBoardForConversationOwner,
	getItemHtml,
	hasBoard,
	latestUserMessageId,
	listBoardItems,
	type BoardRow
} from '../../boards/repo.js';
import { publishServerEvent } from '../../events/bus.js';
import { applyOps, BoardOpError, type ApplyResult } from '../../boards/service.js';
import { arrowGeometry, planAdds, specProps, type ItemSpec } from '../../boards/placement.js';
import { describeBoard, describeItem, rectText } from '../../boards/describe.js';
import type { CallerContext } from '../types.js';
import { err, text } from './shared.js';

const CHAT_PREFIX = "This conversation's canvas:";
const GATEWAY_PREFIX = "A Chatty chat's canvas, named by conversation_id:";
/** Ceiling for HTML returned by canvas_get_board include_html, all pages together. */
const MAX_HTML_OUT = 256 * 1024;
const ARRANGE_GAP = 24;

const point = z.tuple([z.number(), z.number()]);
const propFields = {
	text: z.string().optional().describe('note/text: the text; arrow: its label'),
	color: z.enum(NOTE_COLORS).optional().describe('note colour'),
	title: z.string().optional().describe('frame, html or image title'),
	size: z.enum(TEXT_SIZES).optional().describe('text size'),
	attachmentId: z.string().optional().describe('image: a conversation attachment id'),
	src: z.string().optional().describe('image: an http(s) URL'),
	alt: z.string().optional().describe('image: alt text'),
	points: z
		.array(point)
		.min(2)
		.optional()
		.describe('arrow: [x, y] points in board coordinates, start to end')
};
const geometry = {
	x: z.number().optional(),
	y: z.number().optional(),
	w: z.number().positive().optional(),
	h: z.number().positive().optional()
};

const itemSpec = z.object({
	id: itemIdSchema
		.optional()
		.describe('Your own id, so later items in this call (or arrows) can refer to it'),
	type: z.enum(ITEM_TYPES),
	...geometry,
	parent: itemIdSchema.optional().describe('A frame id: the item goes on a grid inside it'),
	...propFields,
	html: z.string().optional().describe('html: a complete document (prefer canvas_set_html)'),
	summary: z.string().max(200).optional().describe('html: what this version is')
});

const patch = z.object({
	id: itemIdSchema,
	...geometry,
	parent: itemIdSchema
		.nullable()
		.optional()
		.describe('Move into this frame; null takes it out of its frame'),
	...propFields,
	order: z.enum(['front', 'back']).optional()
});

const opsSchema = z.array(boardOpSchema);

function htmlTooBig(html: string): string | null {
	const bytes = Buffer.byteLength(html, 'utf8');
	if (bytes <= MAX_HTML_BYTES) return null;
	return (
		`the document is ${Math.ceil(bytes / 1024)} KB; a version holds at most ${MAX_HTML_BYTES / 1024} KB. ` +
		'Keep pages under 30 KB: inline CSS, no base64 images (use image items or URLs), split large pages'
	);
}

/** Lines for a write's result: each changed item with its final rect, then what was deleted. */
function summarize(result: ApplyResult, heading: string, ids?: readonly string[]): string {
	const order = ids ?? result.items.map((i) => i.id);
	const byId = new Map(result.items.map((i) => [i.id, i]));
	const lines = [heading];
	for (const id of order) {
		const item = byId.get(id);
		if (item) lines.push(describeItem(item));
	}
	for (const item of result.items) if (!order.includes(item.id)) lines.push(describeItem(item));
	if (result.deleted.length) lines.push(`deleted: ${result.deleted.join(', ')}`);
	return lines.join('\n');
}

export function createBoardServer(ctx: CallerContext): McpServer {
	const server = new McpServer({ name: 'ai-chat-board', version: '0.1.0' });

	// In a chat turn the tools act on that conversation's canvas. Through the MCP gateway (a coding
	// agent) there is no conversation, so every tool names one: `conversation_id`, which the coding
	// turn's message carries. Its type claims a string, but chat turns never get the field.
	const byConversation = !ctx.conversationId;
	const PREFIX = byConversation ? GATEWAY_PREFIX : CHAT_PREFIX;
	const target = (
		byConversation
			? {
					conversation_id: z
						.string()
						.min(1)
						.max(64)
						.describe('The chat whose canvas to use (its id is in your task)')
				}
			: {}
	) as { conversation_id: z.ZodString };

	const board = (conversationId: string | undefined): BoardRow | undefined => {
		const db = getDb();
		if (ctx.conversationId) return getBoardByConversation(db, ctx.conversationId);
		if (!conversationId) return undefined;
		const existed = hasBoard(db, conversationId);
		const b = ensureBoardForConversationOwner(db, ctx.userId, conversationId);
		// A new canvas: the sidebar shows the board icon, an open chat offers the canvas view.
		if (b && !existed)
			publishServerEvent(ctx.userId, { type: 'conversation.updated', conversationId });
		return b;
	};

	/** Runs a tool body against the board, turning refusals into tool errors. */
	const withBoard = async (
		conversationId: string | undefined,
		fn: (b: BoardRow) => CallToolResult | Promise<CallToolResult>
	): Promise<CallToolResult> => {
		const b = board(conversationId);
		if (!b) {
			return err(
				byConversation
					? `conversation ${conversationId ?? '(none)'} is not one of your chats`
					: 'this conversation has no canvas'
			);
		}
		try {
			return await fn(b);
		} catch (e) {
			if (e instanceof BoardOpError) return err(e.message);
			throw e;
		}
	};

	/** Validates and applies ops as this turn's AI change. */
	const apply = (b: BoardRow, ops: BoardOp[]): ApplyResult => {
		const parsed = opsSchema.safeParse(ops);
		if (!parsed.success) {
			throw new BoardOpError(
				parsed.error.issues.map((i) => `${i.path.join('.') || 'value'}: ${i.message}`).join('; ')
			);
		}
		const db = getDb();
		return applyOps(db, ctx.userId, b.id, parsed.data, {
			kind: 'ai',
			turnId: byConversation ? latestUserMessageId(db, b.conversation_id) : (ctx.messageId ?? null),
			signal: ctx.signal
		});
	};

	server.registerTool(
		'canvas_get_board',
		{
			description:
				`${PREFIX} lists its items, one per line: id, type, label, @x,y wxh, frame, HTML version. ` +
				"Call it before larger edits. Pass frame to list one frame; include_html to get the pages' source.",
			inputSchema: {
				...target,
				frame: itemIdSchema.optional().describe('Only this frame and its items'),
				include_html: z.boolean().optional().describe('Append the current HTML of the pages listed')
			}
		},
		async ({ conversation_id, frame, include_html }) =>
			withBoard(conversation_id, (b) => {
				const db = getDb();
				const items = listBoardItems(db, b.id);
				const out = describeBoard(b, items, { frame });
				if (out === null) return err(`frame ${frame} does not exist`);
				if (!include_html) return text(out);
				const pages = items.filter(
					(i) => i.type === 'html' && (!frame || i.id === frame || i.parentId === frame)
				);
				const parts = [out];
				let used = 0;
				for (const page of pages) {
					const html = getItemHtml(db, b.id, page.id);
					if (!html) continue;
					if (used + html.content.length > MAX_HTML_OUT) {
						parts.push(`\n--- ${page.id}: left out (output limit); ask for its frame alone`);
						continue;
					}
					used += html.content.length;
					parts.push(`\n--- ${page.id} v${html.n} ---\n${html.content}`);
				}
				return text(parts.join('\n'));
			})
	);

	server.registerTool(
		'canvas_add_items',
		{
			description:
				`${PREFIX} adds notes, text, images, html pages, frames and arrows. Leave out x/y (and usually w/h) ` +
				'and the server places items without overlaps; give parent to put items on a grid inside a frame ' +
				'(it grows to fit). Give ids to frames you fill in the same call. Returns ids and final rects.',
			inputSchema: { ...target, items: z.array(itemSpec).min(1).max(MAX_OPS_PER_CALL) }
		},
		async ({ conversation_id, items }) =>
			withBoard(conversation_id, (b) => {
				for (const s of items) {
					const tooBig = s.html !== undefined ? htmlTooBig(s.html) : null;
					if (tooBig) return err(`${s.id ?? s.title ?? 'html item'}: ${tooBig}`);
				}
				const plan = planAdds(listBoardItems(getDb(), b.id), items as ItemSpec[]);
				const result = apply(b, plan.ops);
				const created = [...result.created];
				// Report in the order the items were asked for.
				const bySpec = new Map(plan.specIndex.map((spec, k) => [spec, created[k]]));
				const ids = items.map((_, i) => bySpec.get(i)!).filter(Boolean);
				return text(
					summarize(result, `added ${ids.length} item${ids.length === 1 ? '' : 's'}:`, ids)
				);
			})
	);

	server.registerTool(
		'canvas_update_items',
		{
			description:
				`${PREFIX} changes items: move/resize (x, y, w, h), text, colour, title, frame (parent), ` +
				'stacking (order). Moving a frame moves its items. Only the fields given change.',
			inputSchema: { ...target, patches: z.array(patch).min(1).max(MAX_OPS_PER_CALL) }
		},
		async ({ conversation_id, patches }) =>
			withBoard(conversation_id, (b) => {
				const items = new Map(listBoardItems(getDb(), b.id).map((i) => [i.id, i]));
				const ops: BoardOp[] = patches.map((p) => {
					const item = items.get(p.id);
					if (!item) throw new BoardOpError(`item ${p.id} does not exist`);
					const op: UpdateOp = { op: 'update', id: p.id };
					const props = specProps(item.type, p.id, p);
					if (item.type === 'arrow' && p.points) {
						const g = arrowGeometry(p.points);
						props.points = g.points;
						Object.assign(op, g.rect);
					}
					for (const k of ['x', 'y', 'w', 'h'] as const) if (p[k] !== undefined) op[k] = p[k];
					if (p.parent !== undefined) op.parentId = p.parent;
					if (p.order) op.order = p.order;
					if (Object.keys(props).length) op.props = props;
					return op;
				});
				const result = apply(b, ops);
				return text(
					summarize(result, `updated ${patches.length} item${patches.length === 1 ? '' : 's'}:`)
				);
			})
	);

	server.registerTool(
		'canvas_set_html',
		{
			description:
				`${PREFIX} creates an HTML page item (no id) or adds a new version to one (id). Send a complete, ` +
				'self-contained document under 30 KB: inline CSS, no base64 images. summary labels the version ' +
				'("tighter header"). Earlier versions stay available to the user.',
			inputSchema: {
				...target,
				id: itemIdSchema.optional().describe('An existing html item: adds a version'),
				title: z.string().max(200).optional(),
				html: z.string().min(1),
				summary: z.string().max(200).optional().describe('What changed in this version'),
				parent: itemIdSchema.optional().describe('New pages: the frame to put it in'),
				w: z
					.number()
					.positive()
					.optional()
					.describe('Width, e.g. 390 for mobile, 1280 for desktop'),
				h: z.number().positive().optional()
			}
		},
		async ({ conversation_id, id, title, html, summary, parent, w, h }) =>
			withBoard(conversation_id, (b) => {
				const tooBig = htmlTooBig(html);
				if (tooBig) return err(tooBig);
				const items = listBoardItems(getDb(), b.id);
				if (!id) {
					const plan = planAdds(items, [{ type: 'html', title, html, summary, parent, w, h }]);
					const result = apply(b, plan.ops);
					const newId = result.created[0];
					return text(summarize(result, `created page ${newId}:`, [newId]));
				}
				const item = items.find((i) => i.id === id);
				if (!item) return err(`item ${id} does not exist; leave out id to create a new page`);
				if (item.type !== 'html') return err(`${id} is a ${item.type}, not an html item`);
				const ops: BoardOp[] = [{ op: 'setHtml', id, html, summary }];
				const change: UpdateOp = { op: 'update', id };
				if (title !== undefined) change.props = { title };
				if (w !== undefined) change.w = w;
				if (h !== undefined) change.h = h;
				if (parent !== undefined) change.parentId = parent;
				if (Object.keys(change).length > 2) ops.push(change);
				const result = apply(b, ops);
				return text(summarize(result, `${id}: new version`, [id]));
			})
	);

	server.registerTool(
		'canvas_delete_items',
		{
			description:
				`${PREFIX} deletes items (the user can undo). Deleting a frame keeps its items on the board ` +
				'unless with_children is true.',
			inputSchema: {
				...target,
				ids: z.array(itemIdSchema).min(1).max(MAX_OPS_PER_CALL),
				with_children: z.boolean().optional()
			}
		},
		async ({ conversation_id, ids, with_children }) =>
			withBoard(conversation_id, (b) => {
				const items = new Map(listBoardItems(getDb(), b.id).map((i) => [i.id, i]));
				const unique = [...new Set(ids)];
				const gone = new Set(unique);
				// A frame deleted with its children takes them along; don't delete them twice.
				const ops: BoardOp[] = unique
					.filter((id) => {
						const parent = items.get(id)?.parentId;
						return !(with_children && parent && gone.has(parent));
					})
					.map((id) => ({ op: 'delete', id, withChildren: with_children }));
				const result = apply(b, ops);
				return text(
					summarize(
						result,
						`deleted ${result.deleted.length} item${result.deleted.length === 1 ? '' : 's'}`
					)
				);
			})
	);

	server.registerTool(
		'canvas_arrange',
		{
			description:
				`${PREFIX} lays items out tidily in a grid, row or column, keeping their sizes: either ids ` +
				'(starting where the first of them is) or every item in a frame (the frame grows to fit).',
			inputSchema: {
				...target,
				ids: z.array(itemIdSchema).min(1).max(MAX_OPS_PER_CALL).optional(),
				frame: itemIdSchema.optional(),
				layout: z.enum(['grid', 'row', 'column']),
				gap: z.number().min(0).max(1000).optional()
			}
		},
		async ({ conversation_id, ids, frame, layout, gap = ARRANGE_GAP }) =>
			withBoard(conversation_id, (b) => {
				if (!ids === !frame) return err('pass either ids or frame');
				const all = listBoardItems(getDb(), b.id);
				const byId = new Map(all.map((i) => [i.id, i]));
				let targets: BoardItem[];
				let origin: { x: number; y: number };
				let frameItem: BoardItem | undefined;
				if (frame) {
					frameItem = byId.get(frame);
					if (!frameItem || frameItem.type !== 'frame') return err(`frame ${frame} does not exist`);
					targets = all.filter((i) => i.parentId === frame).sort((a, c) => a.y - c.y || a.x - c.x);
					if (targets.length === 0) return err(`frame ${frame} is empty`);
					origin = { x: frameItem.x + gap, y: frameItem.y + gap };
				} else {
					targets = [];
					for (const id of new Set(ids)) {
						const item = byId.get(id);
						if (!item) return err(`item ${id} does not exist`);
						targets.push(item);
					}
					const bounds = boundsOf(targets)!;
					origin = { x: bounds.x, y: bounds.y };
				}
				const positions = arrange(targets, layout, origin, gap);
				const ops: BoardOp[] = [];
				targets.forEach((t, i) => {
					const p = positions[i];
					if (Math.round(p.x) !== Math.round(t.x) || Math.round(p.y) !== Math.round(t.y))
						ops.push({ op: 'update', id: t.id, x: Math.round(p.x), y: Math.round(p.y) });
				});
				if (frameItem) {
					const placed = targets.map((t, i) => ({ ...positions[i], w: t.w, h: t.h }));
					const grown = growToFit(frameItem, placed, gap);
					if (grown.w !== frameItem.w || grown.h !== frameItem.h)
						ops.push({
							op: 'update',
							id: frameItem.id,
							w: Math.round(grown.w),
							h: Math.round(grown.h)
						});
				}
				if (ops.length === 0) return text('already arranged; nothing moved');
				const result = apply(b, ops);
				const lines = [`arranged ${targets.length} items (${layout}):`];
				for (const item of result.items) lines.push(`${item.id} ${rectText(item)}`);
				return text(lines.join('\n'));
			})
	);

	return server;
}
