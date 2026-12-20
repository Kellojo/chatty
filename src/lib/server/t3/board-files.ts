// Files a coding agent puts on its chat's canvas by path (canvas_set_html / canvas_add_items
// through the MCP gateway): Chatty reads them from the coding machine, so a page or an image
// never has to pass through the agent's context as a tool argument. Only files inside the task's
// workspace are read (see workspaceFile).

import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { hasImageExtension } from '$lib/coding-assets.js';
import type { Db } from '../db/index.js';
import { createAttachment } from '../db/repo/attachments.js';
import { ensureAttachmentsDir, sanitizeFilename } from '../workspaces.js';
import { fetchThreadImage } from './assets.js';
import { readCodingFile, workspaceFile } from './files.js';
import { CodingTaskError } from './tasks.js';

/** The last segment of a path, either separator. */
export function baseName(file: string): string {
	return file.split(/[\\/]/).pop() ?? file;
}

/** An HTML page from the task's workspace, read whole. */
export async function readWorkspaceHtml(
	db: Db,
	userId: string,
	conversationId: string,
	file: string
): Promise<string> {
	// Resolving first keeps the read inside the workspace (readCodingFile alone would also open
	// paths the agent mentioned elsewhere).
	await workspaceFile(db, userId, conversationId, file);
	const read = await readCodingFile(db, userId, conversationId, file);
	if (!read.exists) throw new CodingTaskError(404, `${file} does not exist`);
	if (read.truncated) {
		throw new CodingTaskError(413, `${file} is too large to read whole (${read.byteLength} bytes)`);
	}
	return read.contents;
}

/** An image from the task's workspace, saved as a conversation attachment for an image item. */
export async function saveWorkspaceImage(
	db: Db,
	userId: string,
	conversationId: string,
	file: string
): Promise<{ attachmentId: string; name: string }> {
	const name = baseName(file);
	if (!hasImageExtension(name)) {
		throw new CodingTaskError(
			415,
			`${name} is not a raster image (png, jpg, gif, webp, avif, bmp); put SVG on the canvas as an html page`
		);
	}
	const { env, threadId, absolutePath } = await workspaceFile(db, userId, conversationId, file);
	const image = await fetchThreadImage(env, threadId, absolutePath);
	const bytes = Buffer.from(image.bytes);
	const storedName = `${randomUUID()}-${sanitizeFilename(name)}`;
	const dir = await ensureAttachmentsDir(conversationId);
	await fs.writeFile(path.join(dir, storedName), bytes);
	const row = createAttachment(db, {
		kind: 'image',
		path: path.join(conversationId, 'attachments', storedName),
		mime: image.contentType,
		sha256: createHash('sha256').update(bytes).digest('hex')
	});
	return { attachmentId: row.id, name };
}
