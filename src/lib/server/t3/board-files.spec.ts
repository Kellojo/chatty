import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

// T3 reads (workspace resolution, file contents, signed image URLs) are stood in for.
const t3 = vi.hoisted(() => ({
	workspaceFile: vi.fn(),
	readCodingFile: vi.fn(),
	fetchThreadImage: vi.fn(),
	dir: ''
}));
vi.mock('./files.js', () => ({
	workspaceFile: t3.workspaceFile,
	readCodingFile: t3.readCodingFile
}));
vi.mock('./assets.js', () => ({ fetchThreadImage: t3.fetchThreadImage }));
vi.mock('../workspaces.js', () => ({
	ensureAttachmentsDir: async () => t3.dir,
	sanitizeFilename: (name: string) => name
}));

vi.resetModules();
process.env.DATABASE_PATH = ':memory:';
process.env.APP_SECRET = 'test-secret-test-secret';

const { readWorkspaceHtml, saveWorkspaceImage, baseName } = await import('./board-files.js');
const { getDb, closeDb } = await import('../db/index.js');
const { getAttachment } = await import('../db/repo/attachments.js');
const { CodingTaskError } = await import('./tasks.js');

const env = { id: 'env-1' };

beforeEach(async () => {
	closeDb();
	vi.clearAllMocks();
	t3.dir = await fs.mkdtemp(path.join(os.tmpdir(), 'board-files-'));
	t3.workspaceFile.mockImplementation(async (_db, _u, _c, file: string) => ({
		env,
		threadId: 'th-1',
		absolutePath: `/work/${file}`
	}));
});

afterAll(async () => {
	if (t3.dir) await fs.rm(t3.dir, { recursive: true, force: true });
});

describe('readWorkspaceHtml', () => {
	it('reads a page inside the workspace whole', async () => {
		t3.readCodingFile.mockResolvedValueOnce({
			exists: true,
			truncated: false,
			contents: '<h1>Hi</h1>',
			byteLength: 11
		});
		await expect(readWorkspaceHtml(getDb(), 'u1', 'c1', 'out/a.html')).resolves.toBe('<h1>Hi</h1>');
		expect(t3.workspaceFile).toHaveBeenCalledWith(expect.anything(), 'u1', 'c1', 'out/a.html');
	});

	it('refuses files outside the workspace before reading them', async () => {
		t3.workspaceFile.mockRejectedValueOnce(new CodingTaskError(404, 'outside'));
		await expect(readWorkspaceHtml(getDb(), 'u1', 'c1', '/etc/passwd')).rejects.toThrow('outside');
		expect(t3.readCodingFile).not.toHaveBeenCalled();
	});

	it('refuses missing and truncated files', async () => {
		t3.readCodingFile.mockResolvedValueOnce({ exists: false, truncated: false, contents: '' });
		await expect(readWorkspaceHtml(getDb(), 'u1', 'c1', 'a.html')).rejects.toThrow(
			'a.html does not exist'
		);
		t3.readCodingFile.mockResolvedValueOnce({
			exists: true,
			truncated: true,
			contents: '<h1>',
			byteLength: 9_000_000
		});
		await expect(readWorkspaceHtml(getDb(), 'u1', 'c1', 'big.html')).rejects.toThrow(
			'too large to read whole'
		);
	});
});

describe('saveWorkspaceImage', () => {
	it('saves the image as a conversation attachment', async () => {
		const bytes = new Uint8Array([137, 80, 78, 71]);
		t3.fetchThreadImage.mockResolvedValueOnce({ contentType: 'image/png', bytes });
		const saved = await saveWorkspaceImage(getDb(), 'u1', 'c1', 'assets\\logo.png');
		expect(saved.name).toBe('logo.png');
		expect(t3.fetchThreadImage).toHaveBeenCalledWith(env, 'th-1', '/work/assets\\logo.png');
		const row = getAttachment(getDb(), saved.attachmentId)!;
		expect(row).toMatchObject({ kind: 'image', mime: 'image/png' });
		const [file] = await fs.readdir(t3.dir);
		expect(file).toMatch(/-logo\.png$/);
		expect(new Uint8Array(await fs.readFile(path.join(t3.dir, file)))).toEqual(bytes);
	});

	it('refuses anything but raster images, before asking T3', async () => {
		for (const file of ['icon.svg', 'notes.md']) {
			await expect(saveWorkspaceImage(getDb(), 'u1', 'c1', file)).rejects.toThrow(
				'is not a raster image'
			);
		}
		expect(t3.workspaceFile).not.toHaveBeenCalled();
	});
});

describe('baseName', () => {
	it('takes the last segment with either separator', () => {
		expect(baseName('C:\\a\\b.png')).toBe('b.png');
		expect(baseName('/a/b/c.html')).toBe('c.html');
		expect(baseName('d.png')).toBe('d.png');
	});
});
