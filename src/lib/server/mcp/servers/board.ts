// Builtin MCP server "board": the canvas tools for the conversation's own board
// (docs/canvas/PLAN.md §6.1). Every tool is prefixed `canvas_` so none collides with the
// separately connected whiteboard app's tools (get_board, add_elements…, see §2.1).
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { getDb } from '../../db/index.js';
import {
	htmlBoxSize,
	htmlPageSize,
	ITEM_TYPES,
	NOTE_COLORS,
	TEXT_SIZES,
	type BoardItem
} from '$lib/boards/items.js';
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
	isSizedByUser,
	latestUserMessageId,
	listBoardItems,
	type BoardRow
} from '../../boards/repo.js';
import { publishServerEvent } from '../../events/bus.js';
import { applyOps, BoardOpError, type ApplyResult } from '../../boards/service.js';
import {
	arrowGeometry,
	growItemOps,
	planAdds,
	specProps,
	type ItemSpec
} from '../../boards/placement.js';
import { fitPageSpecs, measurePageHeight } from '../../boards/page-fit.js';
import { describeBoard, describeItem, itemRectText } from '../../boards/describe.js';
import { CANVAS_WHEN } from '../../boards/prompt.js';
import { screenshotBoard } from '../../boards/screenshot.js';
import { BrowserUnavailableError, isBrowserConfigured } from '../../browser/sessions.js';
import { remoteImageAccess } from '../../net/image-access.js';
import { readWorkspaceHtml, saveWorkspaceImage } from '../../t3/board-files.js';
import { CodingTaskError } from '../../t3/tasks.js';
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
	src: z
		.string()
		.optional()
		.describe(
			"image: an http(s) URL. Shows by itself only if Chatty's own web search or fetch tool returned that exact URL, or the user trusts its host"
		),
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
	w: z.number().positive().optional().describe("html: the page's own width"),
	h: z
		.number()
		.positive()
		.optional()
		.describe("html: the page's own height; its title bar adds 36 px on the board")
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

/** Gateway calls only: a file on the coding agent's machine, read by Chatty instead of sent. */
const pathField = z
	.string()
	.min(1)
	.max(1024)
	.describe(
		"html or image: a file in your coding workspace (relative to it, or absolute under it). Chatty reads it from your machine, so its contents don't go through this call"
	);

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
	// Coding agents can name a workspace file instead of sending a page or an image (board-files).
	const fileField = (byConversation ? { path: pathField.optional() } : {}) as {
		path: z.ZodOptional<z.ZodString>;
	};
	const addSpec = itemSpec.extend(fileField);

	/**
	 * Swaps each spec's workspace `path` for what it names: an html item's document, an image
	 * item's attachment (titled with the file name unless given one). Before the board is touched,
	 * so a missing file changes nothing.
	 */
	const readFiles = async (
		conversationId: string,
		specs: ReadonlyArray<z.infer<typeof addSpec>>
	): Promise<ItemSpec[] | string> => {
		const out: ItemSpec[] = [];
		for (const { path, ...spec } of specs) {
			if (path === undefined) {
				out.push(spec as ItemSpec);
				continue;
			}
			const label = spec.id ?? spec.title ?? path;
			try {
				if (spec.type === 'html') {
					if (spec.html !== undefined) return `${label}: give html or path, not both`;
					spec.html = await readWorkspaceHtml(getDb(), ctx.userId, conversationId, path);
				} else if (spec.type === 'image') {
					const image = await saveWorkspaceImage(getDb(), ctx.userId, conversationId, path);
					spec.attachmentId = image.attachmentId;
					spec.title ??= image.name;
				} else {
					return `${label}: path is only for html and image items`;
				}
			} catch (e) {
				if (e instanceof CodingTaskError) return `${label}: ${e.message}`;
				throw e;
			}
			out.push(spec as ItemSpec);
		}
		return out;
	};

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

	/** A note on the images among `ids` that the canvas will hold back (image-access.ts), or ''. */
	const blockedImagesNote = (result: ApplyResult, ids: readonly string[]): string => {
		const blocked = result.items.filter(
			(i) =>
				ids.includes(i.id) &&
				i.type === 'image' &&
				!i.props.attachmentId &&
				i.props.src &&
				!remoteImageAccess(getDb(), ctx.userId, i.props.src)
		);
		if (blocked.length === 0) return '';
		return (
			`\n\nwarning: blocked, so the user sees a placeholder: ${blocked.map((i) => i.id).join(', ')}. ` +
			"Chatty loads only image URLs its own web search or fetch tool returned, or from hosts the user trusts. Use Chatty's fetch tool on the page that shows the image and set src to an image URL from its result" +
			(byConversation
				? ', or save the image in your workspace and add it with path.'
				: ', or ask the user to press "Trust host" on the image.')
		);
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
				`${PREFIX} adds notes, text, images, html pages, frames and arrows. ${CANVAS_WHEN} Leave out x/y (and usually w/h) ` +
				'and the server places items without overlaps, html pages as tall as their content; give parent to put items on a grid inside a frame ' +
				'(it grows to fit). Give ids to frames you fill in the same call. Returns ids and final rects.' +
				(byConversation
					? ' Html and image items can name a file in your workspace with path instead of carrying it.'
					: ''),
			inputSchema: { ...target, items: z.array(addSpec).min(1).max(MAX_OPS_PER_CALL) }
		},
		async ({ conversation_id, items: specs }) => {
			const read = byConversation ? await readFiles(conversation_id, specs) : (specs as ItemSpec[]);
			if (typeof read === 'string') return err(read);
			return withBoard(conversation_id, async (b) => {
				for (const s of read) {
					const tooBig = s.html !== undefined ? htmlTooBig(s.html) : null;
					if (tooBig) return err(`${s.id ?? s.title ?? 'html item'}: ${tooBig}`);
				}
				const items = await fitPageSpecs(read);
				const plan = planAdds(listBoardItems(getDb(), b.id), items);
				const result = apply(b, plan.ops);
				const created = [...result.created];
				// Report in the order the items were asked for.
				const bySpec = new Map(plan.specIndex.map((spec, k) => [spec, created[k]]));
				const ids = items.map((_, i) => bySpec.get(i)!).filter(Boolean);
				return text(
					summarize(result, `added ${ids.length} item${ids.length === 1 ? '' : 's'}:`, ids) +
						blockedImagesNote(result, ids)
				);
			});
		}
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
					if (item.type === 'html') {
						const box = htmlBoxSize({ w: p.w ?? 0, h: p.h ?? 0 });
						if (p.w !== undefined) op.w = box.w;
						if (p.h !== undefined) op.h = box.h;
					}
					if (p.parent !== undefined) op.parentId = p.parent;
					if (p.order) op.order = p.order;
					if (Object.keys(props).length) op.props = props;
					return op;
				});
				const result = apply(b, ops);
				return text(
					summarize(result, `updated ${patches.length} item${patches.length === 1 ? '' : 's'}:`) +
						blockedImagesNote(
							result,
							patches.filter((p) => p.src !== undefined).map((p) => p.id)
						)
				);
			})
	);

	server.registerTool(
		'canvas_set_html',
		{
			description:
				`${PREFIX} creates an HTML page item (no id) or adds a new version to one (id). ${CANVAS_WHEN} ` +
				(byConversation
					? 'Give path, a complete self-contained page in your workspace (up to 512 KB; Chatty reads it ' +
						"from your machine, so it doesn't use your context), or send it as html (under 30 KB). "
					: 'Send a complete, self-contained document under 30 KB. ') +
				'Inline CSS and scripts, no base64 images; pages have no network access (no CDNs, web fonts or remote images). summary labels the version ' +
				'("tighter header"). Earlier versions stay available to the user.',
			inputSchema: {
				...target,
				...fileField,
				id: itemIdSchema.optional().describe('An existing html item: adds a version'),
				title: z.string().max(200).optional(),
				html: (byConversation ? z.string().min(1).optional() : z.string().min(1)) as z.ZodString,
				summary: z.string().max(200).optional().describe('What changed in this version'),
				parent: itemIdSchema.optional().describe('New pages: the frame to put it in'),
				w: z
					.number()
					.positive()
					.optional()
					.describe('Width, e.g. 390 for mobile, 1280 for desktop'),
				h: z
					.number()
					.positive()
					.optional()
					.describe(
						"The page's own height, e.g. 844 for a phone screen. Leave out to fit the content"
					)
			}
		},
		async ({ conversation_id, path, id, title, html: sent, summary, parent, w, h }) => {
			let html = sent;
			if (path !== undefined) {
				if (sent !== undefined) return err('give html or path, not both');
				try {
					html = await readWorkspaceHtml(getDb(), ctx.userId, conversation_id, path);
				} catch (e) {
					if (e instanceof CodingTaskError) return err(e.message);
					throw e;
				}
			}
			if (html === undefined) return err('give the page as html, or a workspace file as path');
			return withBoard(conversation_id, async (b) => {
				const tooBig = htmlTooBig(html);
				if (tooBig) return err(tooBig);
				const db = getDb();
				if (!id) {
					const specs = await fitPageSpecs([{ type: 'html', title, html, summary, parent, w, h }]);
					const plan = planAdds(listBoardItems(db, b.id), specs);
					const result = apply(b, plan.ops);
					const newId = result.created[0];
					return text(summarize(result, `created page ${newId}:`, [newId]));
				}
				const before = listBoardItems(db, b.id).find((i) => i.id === id);
				if (!before) return err(`item ${id} does not exist; leave out id to create a new page`);
				if (before.type !== 'html') return err(`${id} is a ${before.type}, not an html item`);
				// A new version may make the item taller, unless the user chose its size.
				const page = htmlPageSize(before);
				const fitted =
					h === undefined && !isSizedByUser(db, b.id, id)
						? await measurePageHeight(html, w ?? page.w, page.h)
						: null;
				const ops: BoardOp[] = [{ op: 'setHtml', id, html, summary }];
				const change: UpdateOp = { op: 'update', id };
				if (title !== undefined) change.props = { title };
				if (w !== undefined) change.w = htmlBoxSize({ w, h: 0 }).w;
				if (h !== undefined) change.h = htmlBoxSize({ w: 0, h }).h;
				if (parent !== undefined) change.parentId = parent;
				if (Object.keys(change).length > 2) ops.push(change);
				// The board may have changed while the page was measured: lay out what is there now.
				if (fitted !== null && !isSizedByUser(db, b.id, id)) {
					const items = listBoardItems(db, b.id).map((i) =>
						i.id === id ? { ...i, w: change.w ?? i.w, parentId: parent ?? i.parentId } : i
					);
					ops.push(...growItemOps(items, id, htmlBoxSize({ w: page.w, h: fitted }).h));
				}
				const result = apply(b, ops);
				return text(summarize(result, `${id}: new version`, [id]));
			});
		}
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
				for (const item of result.items) lines.push(`${item.id} ${itemRectText(item)}`);
				return text(lines.join('\n'));
			})
	);

	// Pictures need the headless browser; without one the tool isn't offered.
	if (isBrowserConfigured()) {
		server.registerTool(
			'canvas_screenshot',
			{
				description:
					`${PREFIX} takes a picture of the whole board, one frame (with what is in it) or one item, ` +
					'so you can see what you built, e.g. to check a page between iterations. An html item is ' +
					'rendered at its own size (full_page: its whole scroll height), any version of it; frames and the board are drawn ' +
					'scaled to fit. theme picks light or dark.',
				inputSchema: {
					...target,
					id: itemIdSchema.optional().describe('An item or frame; leave out for the whole board'),
					version: z
						.number()
						.int()
						.positive()
						.optional()
						.describe('html items: this version instead of the current one'),
					full_page: z
						.boolean()
						.optional()
						.describe("html items: the page's whole scroll height, not just the item's box"),
					theme: z.enum(['light', 'dark']).optional().describe('Default light')
				}
			},
			async ({ conversation_id, id, version, full_page, theme }) =>
				withBoard(conversation_id, async (b) => {
					try {
						const shot = await screenshotBoard(getDb(), b, {
							userId: ctx.userId,
							target: id,
							version,
							fullPage: full_page,
							theme: theme ?? 'light'
						});
						return {
							content: [
								{ type: 'text', text: `Screenshot of ${shot.caption}.` },
								{ type: 'image', data: shot.jpeg.toString('base64'), mimeType: 'image/jpeg' }
							]
						};
					} catch (e) {
						if (e instanceof BrowserUnavailableError) {
							return err(`can't take a screenshot: ${e.message}`);
						}
						throw e;
					}
				})
		);
	}

	return server;
}
