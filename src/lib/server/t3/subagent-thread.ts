// A coding task's subagent, read from its own thread on T3: what it was asked,
// every step it took and its report. Nothing is stored here; T3 keeps the
// thread, so a subagent from long ago can be read as well.

import type { SubagentInfo, SubagentTranscript } from '$lib/subagent-tool.js';
import type { ChatMessage } from '$lib/types.js';
import type { Db } from '../db/index.js';
import { getConversation } from '../db/repo/conversations.js';
import type { T3Connection } from './client.js';
import { taskOnT3 } from './files.js';
import { withT3Connection } from './pool.js';
import {
	applyStreamItem,
	emptyThreadState,
	failureText,
	fetchedOutput,
	messageText,
	renderThreadSegments
} from './projection.js';
import { asTaskError, CodingTaskError } from './tasks.js';

type Rec = Record<string, unknown>;
const rec = (v: unknown): Rec | null =>
	v && typeof v === 'object' && !Array.isArray(v) ? (v as Rec) : null;
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null);
const time = (v: unknown): number | null => {
	const ms = typeof v === 'string' ? Date.parse(v) : NaN;
	return Number.isNaN(ms) ? null : ms;
};

/** A page waits on these calls, so they give up sooner than a background one. */
const CALL_TIMEOUT_MS = 15_000;

const STATUS = new Map<unknown, SubagentInfo['status']>([
	['completed', 'completed'],
	['failed', 'failed'],
	['cancelled', 'stopped'],
	['interrupted', 'stopped']
]);

/**
 * The task's subagent started by `call`, and the thread it works in. Going
 * through the task's own thread keeps the T3 server's other threads out of reach.
 */
export async function subagentItem(
	conn: T3Connection,
	taskThreadId: string,
	call: string
): Promise<{ item: Rec; threadId: string }> {
	const result = await conn.call(
		'orchestration.getTurnItem',
		{ threadId: taskThreadId, itemId: call },
		CALL_TIMEOUT_MS
	);
	const item = rec(rec(result)?.item);
	if (item?.type !== 'subagent') throw new CodingTaskError(404, 'Subagent not found');
	const threadId = str(item.childThreadId);
	if (!threadId) {
		throw new CodingTaskError(
			409,
			item.remoteChild
				? 'This subagent works on another machine. Open its chat in T3 Code.'
				: 'T3 has no chat for this subagent'
		);
	}
	return { item, threadId };
}

/** Runs `fn` against the task's T3 thread, turning failures into CodingTaskErrors. */
export async function onTaskThread<T>(
	db: Db,
	userId: string,
	conversationId: string,
	fn: (conn: T3Connection, threadId: string) => Promise<T>
): Promise<T> {
	const { env, threadId } = taskOnT3(db, userId, conversationId);
	try {
		return await withT3Connection(env, (conn) => fn(conn, threadId));
	} catch (e) {
		throw asTaskError(e, "Could not read the subagent's chat");
	}
}

/** The subagent `call` (the tool call showing it in the task's chat) and its chat so far. */
export async function readCodingSubagent(
	db: Db,
	userId: string,
	conversationId: string,
	call: string
): Promise<SubagentTranscript> {
	const { item, projection } = await onTaskThread(
		db,
		userId,
		conversationId,
		async (conn, taskThreadId) => {
			const { item, threadId } = await subagentItem(conn, taskThreadId, call);
			const projection = await conn.call(
				'orchestration.getThreadProjection',
				{ threadId, fields: ['messages', 'turnItems', 'runtimeRequests'] },
				CALL_TIMEOUT_MS
			);
			return { item, projection };
		}
	);
	const status = STATUS.get(item.status) ?? 'running';
	const startedAt = time(item.startedAt) ?? time(item.updatedAt) ?? Date.now();
	const subagent: SubagentInfo = {
		id: call,
		description: str(item.title) ?? 'Subagent',
		parentId: conversationId,
		parentTitle: getConversation(db, userId, conversationId)?.title ?? 'Coding task',
		parentIsChat: true,
		status,
		startedAt,
		endedAt: status === 'running' ? null : time(item.completedAt),
		error: status === 'failed' ? (failureText(item) ?? str(item.result)) : null,
		progress: null
	};
	return {
		subagent,
		messages: threadMessages(projection, {
			conversationId,
			startedAt,
			prompt: str(item.prompt),
			running: status === 'running'
		})
	};
}

/** The output of one of the subagent's steps, which its chat leaves out. */
export async function readCodingSubagentOutput(
	db: Db,
	userId: string,
	conversationId: string,
	call: string,
	step: string
): Promise<string> {
	return onTaskThread(db, userId, conversationId, async (conn, taskThreadId) => {
		const { threadId } = await subagentItem(conn, taskThreadId, call);
		const result = await conn.call(
			'orchestration.getTurnItem',
			{ threadId, itemId: step },
			CALL_TIMEOUT_MS
		);
		if (!rec(rec(result)?.item)) throw new CodingTaskError(404, 'Step not found');
		return fetchedOutput(result);
	});
}

/** The thread as chat messages: each message sent to the subagent, then its work on it. */
function threadMessages(
	projection: unknown,
	task: { conversationId: string; startedAt: number; prompt: string | null; running: boolean }
): ChatMessage[] {
	const state = emptyThreadState();
	applyStreamItem(state, { kind: 'snapshot', projection });
	const segments = renderThreadSegments(state);
	const messages: ChatMessage[] = [];
	const add = (
		id: string,
		role: ChatMessage['role'],
		parts: unknown[],
		createdAt: number,
		status: ChatMessage['status'] = 'complete'
	) =>
		messages.push({
			id,
			conversationId: task.conversationId,
			role,
			parts,
			status,
			error: null,
			usage: null,
			createdAt
		});
	// Just started, or its beginning is gone: T3 still knows what it was asked.
	if (!segments[0]?.item && task.prompt) {
		add('prompt', 'user', [{ type: 'text', text: task.prompt }], task.startedAt);
	}
	for (const [i, { item, userMessageId, entries }] of segments.entries()) {
		const at = time(item?.startedAt) ?? task.startedAt;
		const id = userMessageId ?? 'start';
		const text = str(item?.text) ?? (userMessageId ? messageText(state, userMessageId) : null);
		if (text) add(id, 'user', [{ type: 'text', text }], at);
		if (entries.length === 0) continue;
		const working = task.running && i === segments.length - 1;
		add(
			`${id}:reply`,
			'assistant',
			entries.map((entry) => entry.part),
			at,
			working ? 'partial' : 'complete'
		);
	}
	return messages;
}
