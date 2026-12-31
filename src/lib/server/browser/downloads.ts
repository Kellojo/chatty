// Files a page downloads, saved to the chat's workspace. Sessions collect them as
// they start (the model's clicks and the user's in the preview alike), and the
// next tool call saves the finished ones and tells the model where they are.

import { createWriteStream } from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { Download, Page } from 'playwright-core';
import { createLogger } from '../logger.js';
import { resolveInsideReal } from '../safePath.js';
import { sanitizeFilename } from '../workspaces.js';

const log = createLogger('browser');

/** The workspace folder downloads go to. */
const DOWNLOADS_DIR = 'downloads';
const MAX_BYTES = 100 * 1024 * 1024;
/** Files waiting to be saved per session; a page that starts more has them cancelled. */
const MAX_PENDING = 10;
/** A download still running after this is given up on. */
const MAX_RUN_MS = 2 * 60_000;
const MAX_NAME_ATTEMPTS = 100;

export interface PendingDownload {
	download: Download;
	name: string;
	/** Settles once the browser has the whole file: null, or why it failed. */
	finished: Promise<string | null>;
}

/** Collects what `page` downloads in `pending`, PDFs opened in the browser's viewer included. */
export function trackDownloads(page: Page, pending: PendingDownload[]): void {
	page.on('download', (download) => {
		if (pending.length >= MAX_PENDING) {
			void download.cancel().catch(() => undefined);
			return;
		}
		const timer = setTimeout(() => void download.cancel().catch(() => undefined), MAX_RUN_MS);
		timer.unref?.();
		pending.push({
			download,
			name: sanitizeFilename(download.suggestedFilename()),
			finished: download
				.failure()
				.catch(() => 'the browser was closed')
				.finally(() => clearTimeout(timer))
		});
	});
	// Receipts and tickets often open in the PDF viewer, which has no text for a
	// snapshot, so those are downloaded as well. Each address once per tab.
	const saved = new Set<string>();
	page.on('load', () => {
		const url = page.url();
		if (saved.has(url)) return;
		page
			.evaluate(() => {
				if (document.contentType !== 'application/pdf') return false;
				const link = document.createElement('a');
				link.href = location.href;
				link.download = '';
				link.click();
				return true;
			})
			.then((isPdf) => isPdf && saved.add(url))
			.catch(() => undefined);
	});
}

/**
 * Saves the finished downloads to the workspace and takes them off `pending`,
 * waiting up to `waitMs` for running ones. Returns one sentence for the model per
 * file, or an empty string when nothing was downloaded.
 */
export async function saveDownloads(
	pending: PendingDownload[],
	workspaceDir: string | null,
	waitMs: number
): Promise<string> {
	const deadline = Date.now() + waitMs;
	const notes: string[] = [];
	for (const item of [...pending]) {
		const failure = await settledBy(item.finished, deadline);
		if (failure === undefined) {
			notes.push(`${item.name} is still downloading: call browser_wait.`);
			continue;
		}
		pending.splice(pending.indexOf(item), 1);
		if (failure !== null) {
			notes.push(`Downloading ${item.name} failed (${failure}).`);
			continue;
		}
		try {
			if (!workspaceDir) throw new Error('this chat has no workspace');
			const file = await saveFile(item, workspaceDir);
			notes.push(
				`Downloaded ${file.path} (${file.bytes} bytes) to the chat's workspace; ` +
					'show that file in your reply so the user can get it.'
			);
		} catch (e) {
			const reason = e instanceof Error ? e.message : String(e);
			log.warn('Browser download could not be saved', { error: reason });
			notes.push(`${item.name} could not be saved (${reason}).`);
		} finally {
			void item.download.delete().catch(() => undefined);
		}
	}
	return notes.join(' ');
}

/** What `promise` resolves to, or undefined when it hasn't by `deadline`. */
async function settledBy<T>(promise: Promise<T>, deadline: number): Promise<T | undefined> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const late = new Promise<undefined>((resolve) => {
		timer = setTimeout(() => resolve(undefined), Math.max(0, deadline - Date.now()));
	});
	return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

async function saveFile(
	{ download, name }: PendingDownload,
	workspaceDir: string
): Promise<{ path: string; bytes: number }> {
	await fsp.mkdir(workspaceDir, { recursive: true });
	// Agents can write to the workspace: a planted symlink must not lead out of it.
	const dir = await resolveInsideReal(workspaceDir, DOWNLOADS_DIR);
	if (!dir) throw new Error('the downloads folder is not usable');
	await fsp.mkdir(dir, { recursive: true });
	const file = await createUnique(dir, name);
	let bytes = 0;
	try {
		const limit = new Transform({
			transform(chunk: Buffer, _encoding, done) {
				bytes += chunk.length;
				if (bytes > MAX_BYTES) done(new Error(`larger than ${MAX_BYTES / 1024 / 1024} MB`));
				else done(null, chunk);
			}
		});
		await pipeline(await download.createReadStream(), limit, createWriteStream(file));
	} catch (e) {
		await fsp.rm(file, { force: true });
		throw e;
	}
	return { path: `${DOWNLOADS_DIR}/${path.basename(file)}`, bytes };
}

/** Creates an empty file called `name`, or "name-2.pdf" and so on when that's taken. */
async function createUnique(dir: string, name: string): Promise<string> {
	const { name: stem, ext } = path.parse(name);
	for (let n = 1; n <= MAX_NAME_ATTEMPTS; n++) {
		const file = path.join(dir, n === 1 ? name : `${stem}-${n}${ext}`);
		try {
			await fsp.writeFile(file, '', { flag: 'wx' });
			return file;
		} catch (e) {
			if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
		}
	}
	throw new Error('too many files with that name');
}
