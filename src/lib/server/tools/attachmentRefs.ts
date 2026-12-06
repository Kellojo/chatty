/**
 * Chat files for external MCP tools. The model knows a chat file only by its
 * attachment id, and an external server can't read Chatty's files, so a string
 * argument whose whole value is `attachment://<id>` is replaced with the file
 * as a `data:` URL before the call goes out. Builtin servers take bare ids and
 * resolve them themselves (see mcp/servers/attachments.ts).
 */
import fsp from 'node:fs/promises';
import { attachmentCache } from '../chat/attachmentCache.js';
import { getDb } from '../db/index.js';
import {
	getConversationAttachment,
	listAttachmentsByConversation,
	type AttachmentRow
} from '../db/repo/attachments.js';
import { resolveAttachment } from '../workspaces.js';

export const ATTACHMENT_REF_PREFIX = 'attachment://';
/** Caps per call: they protect Chatty and the connection, not any one server. */
export const MAX_REFS_PER_CALL = 10;
export const MAX_REF_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_REF_CALL_BYTES = 20 * 1024 * 1024;
const MAX_DEPTH = 32;

const REF_RE = /^attachment:\/\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

export interface SentAttachment {
	id: string;
	bytes: number;
}

/** The attachment id a whole string value refers to, if it is a reference. */
function refId(value: string): string | undefined {
	return REF_RE.exec(value.trim())?.[1].toLowerCase();
}

/** Every reference in the input, in order of first appearance. */
function collectRefs(value: unknown, found: Set<string>, depth = 0): void {
	if (depth > MAX_DEPTH) return;
	if (typeof value === 'string') {
		const id = refId(value);
		if (id) found.add(id);
	} else if (Array.isArray(value)) {
		for (const item of value) collectRefs(item, found, depth + 1);
	} else if (value && typeof value === 'object') {
		for (const item of Object.values(value)) collectRefs(item, found, depth + 1);
	}
}

/** A copy of the input with each reference swapped for its data URL. */
function substitute(value: unknown, urls: Map<string, string>, depth = 0): unknown {
	if (depth > MAX_DEPTH) return value;
	if (typeof value === 'string') {
		const id = refId(value);
		return id ? (urls.get(id) ?? value) : value;
	}
	if (Array.isArray(value)) return value.map((item) => substitute(item, urls, depth + 1));
	if (value && typeof value === 'object') {
		return Object.fromEntries(
			Object.entries(value).map(([k, v]) => [k, substitute(v, urls, depth + 1)])
		);
	}
	return value;
}

const megabytes = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;

/** The decoded size of a cached `data:` URI. */
function cachedSize(dataUri: string): number {
	return Buffer.byteLength(dataUri.slice(dataUri.indexOf(',') + 1), 'base64');
}

function unknownRef(conversationId: string, id: string): Error {
	const ids = listAttachmentsByConversation(getDb(), conversationId).map((a) => a.id);
	const hint = ids.length
		? `this conversation's attachment ids are: ${ids.join(', ')}`
		: 'this conversation has no attachments';
	return new Error(`No attachment ${id} in this conversation; ${hint}`);
}

/**
 * Replaces `attachment://<id>` values with the conversation's files as `data:`
 * URLs. Returns the input itself when it holds no reference. Every limit is
 * checked before any file is read. Throws an error the model can act on for
 * an unknown id, a file of another conversation, no conversation, or a call
 * over the limits.
 */
export async function resolveAttachmentRefs(
	input: unknown,
	{ conversationId }: { conversationId?: string | null }
): Promise<{ input: unknown; sent: SentAttachment[] }> {
	const found = new Set<string>();
	collectRefs(input, found);
	if (found.size === 0) return { input, sent: [] };
	if (!conversationId) {
		throw new Error('attachment:// references only work in a chat conversation');
	}
	if (found.size > MAX_REFS_PER_CALL) {
		throw new Error(`At most ${MAX_REFS_PER_CALL} attachment:// references per tool call`);
	}

	// Pass 1: look every file up and size it.
	const db = getDb();
	const files: { row: AttachmentRow; bytes: number; cached?: string }[] = [];
	for (const id of found) {
		const row = getConversationAttachment(db, conversationId, id);
		if (!row) throw unknownRef(conversationId, id);
		const cached = attachmentCache.get(row.id);
		let bytes: number;
		if (cached !== undefined) bytes = cachedSize(cached);
		else {
			try {
				bytes = (await fsp.stat(await resolveAttachment(row.path))).size;
			} catch {
				throw new Error(`Attachment ${row.id} could not be read from disk`);
			}
		}
		if (bytes > MAX_REF_FILE_BYTES) {
			throw new Error(
				`Attachment ${row.id} is ${megabytes(bytes)}; at most ${megabytes(MAX_REF_FILE_BYTES)} can be passed to a tool`
			);
		}
		files.push({ row, bytes, cached });
	}
	const total = files.reduce((sum, f) => sum + f.bytes, 0);
	if (total > MAX_REF_CALL_BYTES) {
		throw new Error(
			`These attachments add up to ${megabytes(total)}; at most ${megabytes(MAX_REF_CALL_BYTES)} can be passed in one tool call`
		);
	}

	// Pass 2: read them, one at a time.
	const urls = new Map<string, string>();
	for (const { row, cached } of files) {
		let dataUri = cached;
		if (dataUri === undefined) {
			const bytes = await fsp.readFile(await resolveAttachment(row.path));
			dataUri = `data:${row.mime};base64,${bytes.toString('base64')}`;
			attachmentCache.set(row.id, dataUri);
		} else {
			// The type always comes from the row, whatever the cache holds.
			dataUri = `data:${row.mime};base64,${dataUri.slice(dataUri.indexOf(',') + 1)}`;
		}
		urls.set(row.id, dataUri);
	}
	return {
		input: substitute(input, urls),
		sent: files.map((f) => ({ id: f.row.id, bytes: f.bytes }))
	};
}
