// Client helpers shared by everything that sends a chat message: the chat view
// and the background queue runner.

import { compressImage } from './image-compress.js';

export type FilePart = { type: 'file'; url: string; mediaType: string; filename: string };

const SKILL_CMD = /^\/skill\s+([a-z0-9][a-z0-9-]{0,63})\s*/i;

/** Splits a leading `/skill <name>` command off the message text. */
export function parseSkillCommand(text: string): { text: string; skill?: string } {
	const match = text.match(SKILL_CMD);
	if (!match) return { text };
	const skill = match[1];
	const rest = text.slice(match[0].length).trim();
	return { text: rest || `Use the ${skill} skill.`, skill };
}

/** How many attachments are compressed and uploaded at once. */
const UPLOAD_CONCURRENCY = 3;

async function uploadAttachment(conversationId: string, original: File): Promise<FilePart> {
	const file = await compressImage(original);
	const form = new FormData();
	form.append('file', file);
	const res = await fetch(`/api/conversations/${conversationId}/attachments`, {
		method: 'POST',
		body: form
	});
	if (!res.ok) {
		const data = await res.json().catch(() => null);
		throw new Error(data?.message ?? `Failed to upload ${file.name}`);
	}
	const { attachment } = await res.json();
	return {
		type: 'file',
		url: `/api/conversations/${conversationId}/attachments/${attachment.id}`,
		mediaType: attachment.mime,
		filename: attachment.name
	};
}

/**
 * Uploads files as conversation attachments, a few at a time, and returns their
 * message parts in the files' order. The first failure rejects, and no further
 * uploads start after it.
 */
export async function uploadAttachments(
	conversationId: string,
	files: File[]
): Promise<FilePart[]> {
	const parts: FilePart[] = new Array(files.length);
	let next = 0;
	let failed = false;
	const worker = async () => {
		while (!failed && next < files.length) {
			const index = next++;
			try {
				parts[index] = await uploadAttachment(conversationId, files[index]);
			} catch (e) {
				failed = true;
				throw e;
			}
		}
	};
	await Promise.all(
		Array.from({ length: Math.min(UPLOAD_CONCURRENCY, files.length) }, () => worker())
	);
	return parts;
}
