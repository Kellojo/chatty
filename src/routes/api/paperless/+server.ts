import { error, json } from '@sveltejs/kit';
import { z } from 'zod';
import { requireUser } from '$lib/server/auth/guards.js';
import { getDb } from '$lib/server/db/index.js';
import {
	deletePaperlessAccount,
	getPaperlessAccount,
	savePaperlessAccount,
	setPaperlessPrivate
} from '$lib/server/db/repo/paperless.js';
import { checkConnection, normalizeBaseUrl, PaperlessError } from '$lib/server/paperless/client.js';
import type { RequestHandler } from './$types';

// Always the signed-in user's own connection. The token is never sent back.

const connectSchema = z.object({
	url: z.string().max(2000),
	// Printable ASCII only: it goes into a header.
	token: z
		.string()
		.trim()
		.regex(/^[\x21-\x7e]{1,500}$/, 'This doesn’t look like a Paperless token'),
	private: z.boolean().default(false)
});

const patchSchema = z.object({ private: z.boolean() });

/** Connects Paperless, or replaces the connection, once the address and token work. */
export const PUT: RequestHandler = async ({ locals, request }) => {
	const user = requireUser(locals);
	const parsed = connectSchema.safeParse(await request.json().catch(() => null));
	if (!parsed.success) error(400, { message: parsed.error.issues[0]?.message ?? 'Invalid body' });
	const { url, token, private: isPrivate } = parsed.data;
	const baseUrl = normalizeBaseUrl(url);
	if (!baseUrl)
		error(400, { message: 'Enter the full address, like https://paperless.example.com' });
	try {
		await checkConnection({ baseUrl, token });
	} catch (e) {
		if (e instanceof PaperlessError) error(400, { message: e.message });
		throw e;
	}
	savePaperlessAccount(getDb(), user.id, { baseUrl, token, private: isPrivate });
	return json({ account: getPaperlessAccount(getDb(), user.id) });
};

export const PATCH: RequestHandler = async ({ locals, request }) => {
	const user = requireUser(locals);
	const parsed = patchSchema.safeParse(await request.json().catch(() => null));
	if (!parsed.success) error(400, { message: 'Invalid body' });
	if (!setPaperlessPrivate(getDb(), user.id, parsed.data.private)) {
		error(404, { message: 'Paperless is not connected' });
	}
	return json({ account: getPaperlessAccount(getDb(), user.id) });
};

export const DELETE: RequestHandler = ({ locals }) => {
	const user = requireUser(locals);
	deletePaperlessAccount(getDb(), user.id);
	return json({ account: null });
};
