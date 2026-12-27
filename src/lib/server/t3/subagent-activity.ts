// What a coding task's subagent is doing, for the card in the task's chat: its
// latest steps and the images it looked at, read from its own thread on T3. Also
// serves the images steps opened, the task's own included.

import {
	MAX_SUBAGENT_IMAGES,
	type CodingSubagentActivity,
	type SubagentImage
} from '$lib/subagent-tool.js';
import { hasImageExtension } from '$lib/coding-assets.js';
import { basename, stepText, viewedImagePath } from '$lib/tool-meta.js';
import type { Db } from '../db/index.js';
import { createLogger } from '../logger.js';
import { fetchThreadImage, type CodingAsset } from './assets.js';
import { taskOnT3 } from './files.js';
import { applyStreamItem, emptyThreadState, renderThreadSegments } from './projection.js';
import { onTaskThread, subagentItem } from './subagent-thread.js';
import { CodingTaskError } from './tasks.js';

const log = createLogger('t3-subagent-activity');

type Rec = Record<string, unknown>;

/** The card's page waits on these calls. */
const CALL_TIMEOUT_MS = 15_000;
/** How many of the latest steps the card shows. */
const RECENT_STEPS = 3;
/** Twice the card's width, for sharp screens. */
const THUMB_WIDTH = 960;

/** The image a turn item opened. T3 names it itself; older servers only have the tool's input. */
function imagePath(item: Rec): string | null {
	if (item.type !== 'dynamic_tool') return null;
	const path =
		typeof item.viewedImagePath === 'string'
			? item.viewedImagePath
			: viewedImagePath(String(item.toolName ?? ''), item.input);
	return path && hasImageExtension(path) ? path : null;
}

const ordinal = (item: Rec) => (typeof item.ordinal === 'number' ? item.ordinal : 0);

/** The steps and images so far of the subagent `call` (the tool call showing it in the chat). */
export async function readCodingSubagentActivity(
	db: Db,
	userId: string,
	conversationId: string,
	call: string
): Promise<CodingSubagentActivity> {
	const projection = await onTaskThread(db, userId, conversationId, async (conn, taskThreadId) => {
		const { threadId } = await subagentItem(conn, taskThreadId, call);
		return conn.call(
			'orchestration.getThreadProjection',
			{ threadId, fields: ['turnItems'] },
			CALL_TIMEOUT_MS
		);
	});
	const state = emptyThreadState();
	applyStreamItem(state, { kind: 'snapshot', projection });
	const steps = renderThreadSegments(state)
		.flatMap((segment) => segment.entries.map((entry) => entry.part))
		.filter((part) => part.type === 'dynamic-tool');
	const base = `/api/coding/tasks/${encodeURIComponent(conversationId)}/subagent/image`;
	const images = [...state.turnItems.values()]
		// Only what it really saw: a step still reading, or one that failed, has no image yet.
		.filter((item) => item.status === 'completed')
		.sort((a, b) => ordinal(a) - ordinal(b))
		.flatMap((item): SubagentImage[] => {
			const path = imagePath(item);
			if (!path) return [];
			const id = String(item.id);
			const url = `${base}?${new URLSearchParams({ call, step: id })}`;
			const at = Date.parse(String(item.completedAt ?? item.startedAt));
			return [
				{
					id,
					name: basename(path),
					url,
					thumbUrl: `${url}&thumb=1`,
					at: Number.isNaN(at) ? null : at
				}
			];
		});
	return {
		steps: steps.length,
		recent: steps.slice(-RECENT_STEPS).map((part) => stepText(part.toolName, part.input)),
		images: images.slice(-MAX_SUBAGENT_IMAGES)
	};
}

/**
 * The image one step of the task opened, or with `call` one of that subagent's
 * steps. Its path comes from T3's record of the step, never from the request, so
 * nothing else on the machine can be read.
 */
export async function readCodingStepImage(
	db: Db,
	userId: string,
	conversationId: string,
	call: string | null,
	step: string,
	thumb: boolean
): Promise<CodingAsset> {
	const path = await onTaskThread(db, userId, conversationId, async (conn, taskThreadId) => {
		const threadId = call ? (await subagentItem(conn, taskThreadId, call)).threadId : taskThreadId;
		const result = await conn.call<{ item?: Rec | null }>(
			'orchestration.getTurnItem',
			{ threadId, itemId: step },
			CALL_TIMEOUT_MS
		);
		return result?.item ? imagePath(result.item) : null;
	});
	if (!path) throw new CodingTaskError(404, 'Image not found');
	const { env, threadId } = taskOnT3(db, userId, conversationId);
	const image = await fetchThreadImage(env, threadId, path);
	return thumb ? shrink(image) : image;
}

/** A small copy for the card; the original when it can't be made. */
async function shrink(image: CodingAsset): Promise<CodingAsset> {
	try {
		// A native module: loaded on first use, so a missing binary doesn't stop the server.
		const sharp = (await import('sharp')).default;
		const bytes = await sharp(image.bytes)
			.resize({ width: THUMB_WIDTH, height: THUMB_WIDTH, fit: 'inside', withoutEnlargement: true })
			.webp({ quality: 78 })
			.toBuffer();
		return { contentType: 'image/webp', bytes };
	} catch (e) {
		log.warn('Could not shrink an image', { error: e instanceof Error ? e.message : String(e) });
		return image;
	}
}
