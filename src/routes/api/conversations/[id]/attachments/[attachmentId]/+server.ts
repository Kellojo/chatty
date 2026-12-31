import { error } from '@sveltejs/kit';
import { requireUser } from '$lib/server/auth/guards.js';
import { getDb } from '$lib/server/db/index.js';
import { getConversation } from '$lib/server/db/repo/conversations.js';
import { getConversationAttachment } from '$lib/server/db/repo/attachments.js';
import { fileResponse } from '$lib/server/http/fileResponse.js';
import { requestedWidth, shrinkImage } from '$lib/server/image-resize.js';
import { untrustedFileHeaders, untrustedFileType } from '$lib/server/http/untrustedFile.js';
import { resolveAttachment } from '$lib/server/workspaces.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals, params, request, url }) => {
	const user = requireUser(locals);
	const db = getDb();
	if (!getConversation(db, user.id, params.id)) error(404, { message: 'Conversation not found' });
	const row = getConversationAttachment(db, params.id, params.attachmentId);
	if (!row) error(404, { message: 'Attachment not found' });
	let filePath: string;
	try {
		filePath = await resolveAttachment(row.path);
	} catch {
		error(404, { message: 'Attachment missing on disk' });
	}
	const cacheControl = 'private, max-age=31536000, immutable';
	// `?w=`: a smaller copy of a raster image.
	const width = requestedWidth(url);
	if (width && row.mime.startsWith('image/') && !row.mime.includes('svg')) {
		const small = await shrinkImage(filePath, width);
		if (small) {
			return new Response(new Uint8Array(small), {
				headers: {
					...untrustedFileHeaders('image/webp'),
					'content-type': 'image/webp',
					'cache-control': cacheControl
				}
			});
		}
	}
	return fileResponse(filePath, request, {
		...untrustedFileHeaders(row.mime),
		'content-type': untrustedFileType(row.mime),
		'cache-control': cacheControl
	}).catch(() => error(404, { message: 'Attachment missing on disk' }));
};
