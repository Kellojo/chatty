import { randomUUID } from 'node:crypto';
import type { Db } from '../index.js';

export interface AttachmentRow {
	id: string;
	message_id: string | null;
	kind: string;
	path: string;
	mime: string;
	sha256: string;
}

/**
 * Ids of the attachments image items on a canvas show. Nothing links those to a message, so
 * whatever deletes attachments has to spare them. Removed items count too: undo brings them back.
 */
const BOARD_ATTACHMENT_IDS = `
	SELECT CASE WHEN json_valid(props) THEN json_extract(props, '$.attachmentId') END AS id
	FROM board_items WHERE type = 'image'`;

/** Whether an unlinked attachment is used by neither a canvas nor a message waiting in the queue. */
const NOT_REFERENCED = `
	NOT EXISTS (SELECT 1 FROM (${BOARD_ATTACHMENT_IDS}) b WHERE b.id = attachments.id)
	AND NOT EXISTS (SELECT 1 FROM queued_messages q WHERE instr(q.parts, attachments.id) > 0)`;

export function createAttachment(
	db: Db,
	input: { kind: string; path: string; mime: string; sha256: string }
): AttachmentRow {
	const id = randomUUID();
	db.prepare(
		'INSERT INTO attachments (id, message_id, kind, path, mime, sha256) VALUES (?, NULL, ?, ?, ?, ?)'
	).run(id, input.kind, input.path, input.mime, input.sha256);
	return getAttachment(db, id)!;
}

export function getAttachment(db: Db, id: string): AttachmentRow | undefined {
	return db.prepare('SELECT * FROM attachments WHERE id = ?').get(id) as AttachmentRow | undefined;
}

/**
 * Looks up an attachment by id, but only if it is stored under the given
 * conversation. Use this for any id that comes from a client or a model.
 */
export function getConversationAttachment(
	db: Db,
	conversationId: string,
	id: string
): AttachmentRow | undefined {
	const row = getAttachment(db, id);
	if (!row) return undefined;
	return row.path.replace(/\\/g, '/').startsWith(`${conversationId}/attachments/`)
		? row
		: undefined;
}

export function linkAttachmentsToMessage(db: Db, messageId: string, ids: string[]): void {
	if (ids.length === 0) return;
	const placeholders = ids.map(() => '?').join(', ');
	db.prepare(
		`UPDATE attachments SET message_id = ? WHERE id IN (${placeholders}) AND message_id IS NULL`
	).run(messageId, ...ids);
}

/** Detaches a message's attachments that a canvas shows, so they survive deleting the message. */
export function detachBoardAttachments(db: Db, messageId: string): void {
	db.prepare(
		`UPDATE attachments SET message_id = NULL
		 WHERE message_id = ? AND id IN (${BOARD_ATTACHMENT_IDS})`
	).run(messageId);
}

/**
 * Moves attachments of messages about to be deleted to a remaining message that shows them too:
 * an edited message sends its kept attachments again by URL, but they stay linked to the original.
 */
export function relinkSharedAttachments(
	db: Db,
	conversationId: string,
	deletedIds: readonly string[]
): void {
	const deleted = new Set(deletedIds);
	const attachmentsOf = db.prepare('SELECT id FROM attachments WHERE message_id = ?');
	const usersOf = db.prepare(
		'SELECT id FROM messages WHERE conversation_id = ? AND instr(parts, ?) > 0'
	);
	const relink = db.prepare('UPDATE attachments SET message_id = ? WHERE id = ?');
	for (const messageId of deletedIds) {
		for (const { id } of attachmentsOf.all(messageId) as { id: string }[]) {
			const users = usersOf.all(conversationId, id) as { id: string }[];
			const remaining = users.find((m) => !deleted.has(m.id));
			if (remaining) relink.run(remaining.id, id);
		}
	}
}

export function listAttachmentsByConversation(db: Db, conversationId: string): AttachmentRow[] {
	return db
		.prepare(
			`SELECT a.* FROM attachments a
			 JOIN messages m ON m.id = a.message_id
			 WHERE m.conversation_id = ?`
		)
		.all(conversationId) as AttachmentRow[];
}

/** Stored paths of every attachment row, `/`-separated (rows written on Windows use `\`). */
export function listAttachmentPaths(db: Db): Set<string> {
	return new Set(
		(db.prepare('SELECT path FROM attachments').all() as { path: string }[]).map((r) =>
			r.path.replace(/\\/g, '/')
		)
	);
}

/**
 * Attachments never linked to a message (uploads that were never sent) in chat
 * conversations, or whose conversation is gone. Those on a canvas or in a queued
 * message are left out, and so are agent-run conversations: images their tools
 * generate are referenced by id but never linked.
 */
export function listUnlinkedChatAttachments(db: Db): AttachmentRow[] {
	const rows = db
		.prepare(
			`SELECT * FROM attachments WHERE message_id IS NULL
			 AND ${NOT_REFERENCED}`
		)
		.all() as AttachmentRow[];
	const kindOf = db.prepare('SELECT kind FROM conversations WHERE id = ?');
	return rows.filter((row) => {
		const conversationId = row.path.replace(/\\/g, '/').split('/')[0];
		const conversation = kindOf.get(conversationId) as { kind: string } | undefined;
		return !conversation || conversation.kind === 'chat';
	});
}

/** Deletes an attachment only while it is still unused (it may have been sent, queued or placed meanwhile). */
export function deleteUnlinkedAttachment(db: Db, id: string): boolean {
	return (
		db
			.prepare(
				`DELETE FROM attachments WHERE id = ? AND message_id IS NULL
				 AND ${NOT_REFERENCED}`
			)
			.run(id).changes > 0
	);
}
