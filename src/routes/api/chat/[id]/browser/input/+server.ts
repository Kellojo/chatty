import { error, json } from '@sveltejs/kit';
import { z } from 'zod';
import { MAX_PREVIEW_INPUT_BATCH } from '$lib/coding-preview.js';
import { requireUser } from '$lib/server/auth/guards.js';
import { sendBrowserInput } from '$lib/server/browser/sessions.js';
import { sanitizePreviewInput } from '$lib/server/t3/preview.js';
import type { RequestHandler } from './$types';

const inputSchema = z.object({
	viewerId: z.string().uuid(),
	messages: z.array(z.unknown()).min(1).max(MAX_PREVIEW_INPUT_BATCH)
});

/** Mouse, keyboard and navigation input for this chat's browser, from its preview. */
export const POST: RequestHandler = async ({ locals, params, request }) => {
	const user = requireUser(locals);
	const parsed = inputSchema.safeParse(await request.json().catch(() => null));
	if (!parsed.success) error(400, { message: parsed.error.issues[0]?.message ?? 'Invalid body' });
	// Checked field by field: the same input the coding preview accepts.
	const messages = parsed.data.messages
		.map(sanitizePreviewInput)
		.filter((m): m is Record<string, unknown> => m !== null);
	if (!(await sendBrowserInput(params.id, user.id, parsed.data.viewerId, messages))) {
		error(410, { message: 'The preview is no longer open' });
	}
	return json({ ok: true });
};
