import { error } from '@sveltejs/kit';
import { getDb } from '../db/index.js';
import { getPaperlessCredentials } from '../db/repo/paperless.js';
import { PaperlessError, type PaperlessConnection } from './client.js';

/** Runs `load` for a document id in the URL with the user's own connection, as a page request. */
export async function fromPaperless<T>(
	userId: string,
	id: string,
	load: (connection: PaperlessConnection, id: number) => Promise<T>
): Promise<T> {
	if (!/^[1-9]\d{0,9}$/.test(id)) error(404, { message: 'Document not found' });
	const account = getPaperlessCredentials(getDb(), userId);
	if (!account) error(404, { message: 'Paperless is not connected' });
	try {
		return await load(account, Number(id));
	} catch (e) {
		if (e instanceof PaperlessError) error(e.status === 404 ? 404 : 502, { message: e.message });
		throw e;
	}
}
