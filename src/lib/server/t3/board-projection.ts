// Puts a coding turn's html_render pages on the chat's canvas (PLAN.md §6.4, "Projection"). The
// follower hands over each finished render once; this loads the page (T3's stored copy, which
// has the agent's local images inlined, else the call's own HTML) and places it.
import { MAX_HTML_BYTES } from '$lib/boards/ops.js';
import { inlineHtml, readHtmlRender } from '$lib/html-render.js';
import type { Db } from '../db/index.js';
import { getBoardByConversation } from '../boards/repo.js';
import { isProjected, projectHtmlPage } from '../boards/projection.js';
import { createLogger } from '../logger.js';
import { injectHtmlRenderBootstrap, loadHtmlRenderPage, type StoredPart } from './html-render.js';

const log = createLogger('t3-board-projection');

export interface RenderToProject {
	part: StoredPart & { toolCallId: string };
	/** The coding turn's user message id. */
	turnId: string | null;
	/** When the run that made it started (ms); renders from before the canvas existed stay off it. */
	runStartedAt: number | null;
	runFinished: boolean;
}

const fits = (html: string) => Buffer.byteLength(html, 'utf8') <= MAX_HTML_BYTES;

/**
 * Whether the render goes on the chat's canvas: 'yes', 'no' (placed already, or older than the
 * canvas), or 'later' while the chat has no canvas (it may get one while the run goes on).
 */
export function wantsProjection(
	db: Db,
	conversationId: string,
	render: RenderToProject
): 'yes' | 'no' | 'later' {
	const board = getBoardByConversation(db, conversationId);
	if (!board) return render.runFinished ? 'no' : 'later';
	if (isProjected(db, board.id, render.part.toolCallId)) return 'no';
	// A finished run from before the canvas was opened: replaying the thread mustn't fill the
	// canvas with old pages. A run still going when it opens does get its pages.
	return !render.runFinished || (render.runStartedAt ?? 0) >= board.created_at ? 'yes' : 'no';
}

export async function projectRender(
	db: Db,
	userId: string,
	conversationId: string,
	render: RenderToProject
): Promise<void> {
	const ref = readHtmlRender({ ...render.part, type: render.part.type ?? '' });
	if (!ref) return;
	let html: string | null = null;
	try {
		const page = await loadHtmlRenderPage(db, userId, conversationId, render.part);
		html = page.html;
	} catch (e) {
		log.warn('Could not load an html_render page for the canvas', {
			conversationId,
			error: e instanceof Error ? e.message : String(e)
		});
	}
	// T3's copy can be large (inlined images): the bare page still fits more often.
	if (!html || !fits(html)) {
		const own = inlineHtml(render.part);
		const bare = own ? injectHtmlRenderBootstrap(own) : null;
		if (bare && fits(bare)) html = bare;
	}
	// Loaded meanwhile, the board may be gone (chat deleted) or the page placed by another pass.
	const board = getBoardByConversation(db, conversationId);
	if (!board) return;
	projectHtmlPage(db, userId, board, {
		renderId: render.part.toolCallId,
		title: ref.title,
		html: html && fits(html) ? html : null,
		height: ref.height,
		turnId: render.turnId
	});
}
