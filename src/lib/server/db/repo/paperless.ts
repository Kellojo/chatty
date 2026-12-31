import { decryptSecret, encryptSecret } from '../../crypto.js';
import type { Db } from '../index.js';

/** A user's Paperless connection without its token. */
export interface PaperlessAccount {
	baseUrl: string;
	/** Its documents are private data: only trusted turns get the tools. */
	private: boolean;
}

interface PaperlessRow {
	base_url: string;
	token_enc: string;
	private: number;
}

function getRow(db: Db, userId: string): PaperlessRow | undefined {
	return db
		.prepare('SELECT base_url, token_enc, private FROM paperless_accounts WHERE user_id = ?')
		.get(userId) as PaperlessRow | undefined;
}

export function getPaperlessAccount(db: Db, userId: string): PaperlessAccount | null {
	const row = getRow(db, userId);
	return row ? { baseUrl: row.base_url, private: row.private === 1 } : null;
}

/** The connection with its decrypted token; it must not leave the server. */
export function getPaperlessCredentials(
	db: Db,
	userId: string
): (PaperlessAccount & { token: string }) | null {
	const row = getRow(db, userId);
	if (!row) return null;
	return {
		baseUrl: row.base_url,
		private: row.private === 1,
		token: decryptSecret(row.token_enc)
	};
}

export function savePaperlessAccount(
	db: Db,
	userId: string,
	input: PaperlessAccount & { token: string }
): void {
	db.prepare(
		`INSERT INTO paperless_accounts (user_id, base_url, token_enc, private, updated_at)
		 VALUES (?, ?, ?, ?, ?)
		 ON CONFLICT (user_id) DO UPDATE SET base_url = excluded.base_url,
		 token_enc = excluded.token_enc, private = excluded.private, updated_at = excluded.updated_at`
	).run(userId, input.baseUrl, encryptSecret(input.token), input.private ? 1 : 0, Date.now());
}

/** False when the user has no connection. */
export function setPaperlessPrivate(db: Db, userId: string, isPrivate: boolean): boolean {
	return (
		db
			.prepare('UPDATE paperless_accounts SET private = ?, updated_at = ? WHERE user_id = ?')
			.run(isPrivate ? 1 : 0, Date.now(), userId).changes > 0
	);
}

export function deletePaperlessAccount(db: Db, userId: string): void {
	db.prepare('DELETE FROM paperless_accounts WHERE user_id = ?').run(userId);
}
