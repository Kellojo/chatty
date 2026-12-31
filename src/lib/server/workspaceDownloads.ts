// Files a tool fetched for the user, kept in the chat's workspace so a reply can show them.

import fsp from 'node:fs/promises';
import path from 'node:path';
import { resolveInsideReal } from './safePath.js';
import { sanitizeFilename } from './workspaces.js';

/** The workspace folder downloads go to. */
const DOWNLOADS_DIR = 'downloads';
const MAX_NAME_ATTEMPTS = 100;

/** `name` made safe for a file, keeping its extension however long it is. */
function safeName(name: string): string {
	const { name: stem, ext } = path.parse(name);
	return sanitizeFilename(stem.slice(0, 100) + ext);
}

/**
 * Saves `body` as `name` in the chat's downloads folder and returns its workspace path. The
 * same file saved again keeps its path; a different one of that name becomes "name-2.pdf".
 */
export async function saveToDownloads(
	workspaceDir: string,
	name: string,
	body: Buffer
): Promise<string> {
	await fsp.mkdir(workspaceDir, { recursive: true });
	// Agents can write to the workspace: a planted symlink must not lead out of it.
	const dir = await resolveInsideReal(workspaceDir, DOWNLOADS_DIR);
	if (!dir) throw new Error('the downloads folder is not usable');
	await fsp.mkdir(dir, { recursive: true });
	const base = safeName(name);
	const { name: stem, ext } = path.parse(base);
	for (let n = 1; n <= MAX_NAME_ATTEMPTS; n++) {
		const candidate = n === 1 ? base : `${stem}-${n}${ext}`;
		const file = path.join(dir, candidate);
		try {
			await fsp.writeFile(file, body, { flag: 'wx' });
			return `${DOWNLOADS_DIR}/${candidate}`;
		} catch (e) {
			if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
		}
		const stat = await fsp.lstat(file);
		if (stat.isFile() && stat.size === body.length && body.equals(await fsp.readFile(file))) {
			return `${DOWNLOADS_DIR}/${candidate}`;
		}
	}
	throw new Error('too many files with that name');
}
