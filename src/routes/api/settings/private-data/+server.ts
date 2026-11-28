import { error, json } from '@sveltejs/kit';
import { z } from 'zod';
import { requireAdmin } from '$lib/server/auth/guards.js';
import { getDb } from '$lib/server/db/index.js';
import {
	CHAT_CHECK_TIMEOUT,
	chatCheckTimeoutMs,
	isChatDetectionEnabled,
	isPrivateDataEnabled,
	setChatCheckTimeoutMs,
	setChatDetectionEnabled,
	setPrivateDataEnabled
} from '$lib/server/privacy/feature.js';
import type { RequestHandler } from './$types';

const bodySchema = z.object({
	/** Lets users mark chats, memory and agents private. */
	privateDataEnabled: z.boolean().optional(),
	/** Checks public chats for private data and makes them private. */
	detectChats: z.boolean().optional(),
	/** The check's time budget per round of calls (ms). */
	chatCheckTimeoutMs: z
		.number()
		.int()
		.min(CHAT_CHECK_TIMEOUT.min)
		.max(CHAT_CHECK_TIMEOUT.max)
		.optional()
});

/** The private-data settings an admin changes in Settings → Private data. */
export const PUT: RequestHandler = async ({ locals, request }) => {
	requireAdmin(locals);
	const parsed = bodySchema.safeParse(await request.json().catch(() => null));
	if (!parsed.success) error(400, { message: parsed.error.issues[0]?.message ?? 'Invalid body' });
	const db = getDb();
	const { privateDataEnabled, detectChats, chatCheckTimeoutMs: timeoutMs } = parsed.data;
	if (privateDataEnabled !== undefined) setPrivateDataEnabled(db, privateDataEnabled);
	if (detectChats !== undefined) setChatDetectionEnabled(db, detectChats);
	if (timeoutMs !== undefined) setChatCheckTimeoutMs(db, timeoutMs);
	return json({
		privateDataEnabled: isPrivateDataEnabled(db),
		detectChats: isChatDetectionEnabled(db),
		chatCheckTimeoutMs: chatCheckTimeoutMs(db)
	});
};
