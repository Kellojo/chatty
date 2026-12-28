// Coding-mode projection (docs/canvas/PLAN.md §6.4): the pages a coding agent publishes with
// T3 Code's html_render land on the chat's canvas by themselves, in an "Agent output" frame, as
// AI changes of the turn that made them. A page re-rendered under the same title becomes a new
// version of its item, so iterating on a mockup doesn't flood the board.
import { createHash } from 'node:crypto';
import type { Db } from '../db/index.js';
import { htmlBoxSize } from '$lib/boards/items.js';
import { MAX_HTML_BYTES, type BoardOp } from '$lib/boards/ops.js';
import { getItemRow, isSizedByUser, listBoardItems, type BoardRow } from './repo.js';
import { applyOps } from './service.js';
import { growItemOps, planAdds, type ItemSpec } from './placement.js';

export const AGENT_OUTPUT_FRAME = 'agent-output';
export const AGENT_OUTPUT_TITLE = 'Agent output';
/** Pages one turn may add; later ones are counted on a single note instead. */
export const MAX_PROJECTED_PER_TURN = 20;
/** T3's html_render frame width. */
const PAGE_WIDTH = 728;

export interface ProjectedPage {
	/** The html_render tool call id. */
	renderId: string;
	title: string;
	/** Null when the page can't go on the canvas (too large): it is then counted as left out. */
	html: string | null;
	height: number;
	/** The coding turn's user message id. */
	turnId: string | null;
}

export type ProjectionOutcome = 'added' | 'versioned' | 'left-out' | 'known';

/** Whether this render was already handled for the board. */
export function isProjected(db: Db, boardId: string, renderId: string): boolean {
	return !!db
		.prepare('SELECT 1 FROM board_projections WHERE board_id = ? AND render_id = ?')
		.get(boardId, renderId);
}

/** Puts one html_render page on the board (once per render id). */
export function projectHtmlPage(
	db: Db,
	userId: string,
	board: BoardRow,
	page: ProjectedPage,
	now = Date.now()
): ProjectionOutcome {
	return db.transaction((): ProjectionOutcome => {
		if (isProjected(db, board.id, page.renderId)) return 'known';
		const record = (itemId: string | null) =>
			db
				.prepare(
					`INSERT INTO board_projections (board_id, render_id, item_id, turn_id, created_at)
					 VALUES (?, ?, ?, ?, ?)`
				)
				.run(board.id, page.renderId, itemId, page.turnId, now);
		const actor = { kind: 'ai' as const, turnId: page.turnId };

		const html =
			page.html && Buffer.byteLength(page.html, 'utf8') <= MAX_HTML_BYTES ? page.html : null;
		const items = listBoardItems(db, board.id);
		const projectedIds = new Set(
			(
				db
					.prepare(
						'SELECT item_id FROM board_projections WHERE board_id = ? AND item_id IS NOT NULL'
					)
					.all(board.id) as { item_id: string }[]
			).map((r) => r.item_id)
		);
		// The page's earlier render, if the user hasn't removed it: re-renders become versions.
		const earlier = html
			? items.findLast(
					(i) => i.type === 'html' && projectedIds.has(i.id) && i.props.title === page.title
				)
			: undefined;
		if (earlier && html) {
			const ops: BoardOp[] = [
				{ op: 'setHtml', id: earlier.id, html, summary: 'Rendered again by the coding agent' }
			];
			if (!isSizedByUser(db, board.id, earlier.id)) {
				const { h } = htmlBoxSize({ w: PAGE_WIDTH, h: page.height });
				ops.push(...growItemOps(items, earlier.id, h));
			}
			applyOps(db, userId, board.id, ops, actor, now);
			record(earlier.id);
			return 'versioned';
		}

		const addedThisTurn = (
			db
				.prepare(
					`SELECT COUNT(*) AS n FROM board_projections
					 WHERE board_id = ? AND turn_id IS ? AND item_id IS NOT NULL`
				)
				.get(board.id, page.turnId) as { n: number }
		).n;
		if (!html || addedThisTurn >= MAX_PROJECTED_PER_TURN) {
			record(null);
			leftOutNote(db, userId, board, page.turnId, now);
			return 'left-out';
		}

		// The frame: reused while it is on the board; recreated unless the user deleted it.
		const frame = getItemRow(db, board.id, AGENT_OUTPUT_FRAME);
		const specs: ItemSpec[] = [];
		if (!frame) specs.push({ id: AGENT_OUTPUT_FRAME, type: 'frame', title: AGENT_OUTPUT_TITLE });
		const inFrame = !frame || frame.deleted_at === null;
		specs.push({
			type: 'html',
			title: page.title,
			html,
			summary: 'Rendered by the coding agent',
			w: PAGE_WIDTH,
			h: page.height,
			parent: inFrame ? AGENT_OUTPUT_FRAME : undefined
		});
		const plan = planAdds(items, specs);
		const result = applyOps(db, userId, board.id, plan.ops, actor, now);
		const itemId = result.created[result.created.length - 1];
		record(itemId);
		return 'added';
	})();
}

/** One note per turn saying how many of its pages aren't on the canvas. */
function leftOutNote(db: Db, userId: string, board: BoardRow, turnId: string | null, now: number) {
	const count = (
		db
			.prepare(
				`SELECT COUNT(*) AS n FROM board_projections
				 WHERE board_id = ? AND turn_id IS ? AND item_id IS NULL`
			)
			.get(board.id, turnId) as { n: number }
	).n;
	const text = `${count} more page${count === 1 ? '' : 's'} from this coding turn ${count === 1 ? 'is' : 'are'} only in the chat (too many or too large for the canvas).`;
	const id = `more-${createHash('sha256')
		.update(turnId ?? '')
		.digest('hex')
		.slice(0, 12)}`;
	const existing = getItemRow(db, board.id, id);
	const actor = { kind: 'ai' as const, turnId };
	if (existing) {
		if (existing.deleted_at === null) {
			applyOps(db, userId, board.id, [{ op: 'update', id, props: { text } }], actor, now);
		}
		return;
	}
	const frame = getItemRow(db, board.id, AGENT_OUTPUT_FRAME);
	const plan = planAdds(listBoardItems(db, board.id), [
		{
			id,
			type: 'note',
			color: 'gray',
			text,
			parent: frame && frame.deleted_at === null ? AGENT_OUTPUT_FRAME : undefined
		}
	]);
	applyOps(db, userId, board.id, plan.ops, actor, now);
}
