import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.resetModules();
process.env.DATABASE_PATH = ':memory:';
process.env.APP_SECRET = 'test-secret-test-secret';
process.env.WORKSPACES_VOLUME = '.test-workspaces-attachment-refs';

const fsp = await import('node:fs/promises');
const path = await import('node:path');
const { getDb, closeDb } = await import('../db/index.js');
const { createConversation } = await import('../db/repo/conversations.js');
const { createMessage } = await import('../db/repo/messages.js');
const { createAttachment, linkAttachmentsToMessage } = await import('../db/repo/attachments.js');
const { attachmentCache } = await import('../chat/attachmentCache.js');
const refs = await import('./attachmentRefs.js');
const { resolveAttachmentRefs, MAX_REF_FILE_BYTES, MAX_REF_CALL_BYTES } = refs;

const ROOT = path.resolve('.test-workspaces-attachment-refs');
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4]);

function seedUser() {
	getDb()
		.prepare(
			'INSERT INTO "user" (id, name, email, emailVerified, createdAt, updatedAt, role) VALUES (?, ?, ?, 0, 0, 0, ?)'
		)
		.run('u1', 'A', 'u1@example.com', 'user');
}

/** Stores a file under the conversation and returns its attachment id. */
async function attach(
	conversationId: string,
	bytes: Buffer | number,
	opts: { mime?: string; link?: boolean } = {}
): Promise<string> {
	const dir = path.join(ROOT, conversationId, 'attachments');
	await fsp.mkdir(dir, { recursive: true });
	const name = `${Math.random().toString(36).slice(2)}.png`;
	const file = path.join(dir, name);
	if (typeof bytes === 'number') {
		const handle = await fsp.open(file, 'w');
		await handle.truncate(bytes);
		await handle.close();
	} else await fsp.writeFile(file, bytes);
	const row = createAttachment(getDb(), {
		kind: 'image',
		path: path.join(conversationId, 'attachments', name),
		mime: opts.mime ?? 'image/png',
		sha256: 'x'
	});
	if (opts.link !== false) {
		const msg = createMessage(getDb(), { conversationId, role: 'user', parts: [] });
		linkAttachmentsToMessage(getDb(), msg.id, [row.id]);
	}
	return row.id;
}

describe('resolveAttachmentRefs', () => {
	let conv: string;
	beforeEach(() => {
		closeDb();
		attachmentCache.clear();
		seedUser();
		conv = createConversation(getDb(), 'u1', { title: 't' }).id;
	});

	afterEach(async () => {
		vi.restoreAllMocks();
		await fsp.rm(ROOT, { recursive: true, force: true });
	});

	it('swaps whole-value references anywhere in the input for data URLs', async () => {
		const a = await attach(conv, PNG);
		// Files made earlier in this turn aren't linked to a message yet.
		const b = await attach(conv, PNG, { mime: 'image/jpeg', link: false });
		const input = {
			board_id: 'b1',
			elements: [
				{ type: 'image', data: `attachment://${a}` },
				{ type: 'image', url: `  attachment://${b.toUpperCase()}  ` },
				{ type: 'text', text: `see attachment://${a} for details` }
			]
		};
		const original = structuredClone(input);
		const { input: out, sent } = await resolveAttachmentRefs(input, { conversationId: conv });
		const els = (out as { elements: Record<string, string>[] }).elements;
		expect(els[0].data).toBe(`data:image/png;base64,${PNG.toString('base64')}`);
		// Field names don't matter: a reference in `url` is replaced too.
		expect(els[1].url).toBe(`data:image/jpeg;base64,${PNG.toString('base64')}`);
		// A mention inside other text is left alone.
		expect(els[2].text).toBe(`see attachment://${a} for details`);
		expect(sent).toEqual([
			{ id: a, bytes: PNG.length },
			{ id: b, bytes: PNG.length }
		]);
		expect(input).toEqual(original);
	});

	it('returns input without references untouched, even without a conversation', async () => {
		const input = { q: 'hello', n: 1 };
		const result = await resolveAttachmentRefs(input, { conversationId: null });
		expect(result.input).toBe(input);
		expect(result.sent).toEqual([]);
	});

	it('refuses ids it cannot resolve and names the ones that exist', async () => {
		const mine = await attach(conv, PNG);
		const other = createConversation(getDb(), 'u1', { title: 'other' }).id;
		const foreign = await attach(other, PNG);
		await expect(
			resolveAttachmentRefs({ data: `attachment://${foreign}` }, { conversationId: conv })
		).rejects.toThrow(new RegExp(`No attachment ${foreign}.*${mine}`));
		await expect(
			resolveAttachmentRefs({ data: `attachment://${mine}` }, { conversationId: null })
		).rejects.toThrow(/only work in a chat conversation/);
	});

	it('enforces the limits before reading any file', async () => {
		const read = vi.spyOn(fsp.default, 'readFile');
		const big = await attach(conv, MAX_REF_FILE_BYTES + 1);
		await expect(
			resolveAttachmentRefs({ data: `attachment://${big}` }, { conversationId: conv })
		).rejects.toThrow(/at most 10\.0 MB can be passed to a tool/);

		const third = Math.floor(MAX_REF_CALL_BYTES / 3) + 1;
		const parts = await Promise.all([1, 2, 3].map(() => attach(conv, third)));
		await expect(
			resolveAttachmentRefs(
				parts.map((id) => `attachment://${id}`),
				{ conversationId: conv }
			)
		).rejects.toThrow(/at most 20\.0 MB can be passed in one tool call/);

		const many = await Promise.all(Array.from({ length: 11 }, () => attach(conv, PNG)));
		await expect(
			resolveAttachmentRefs(
				many.map((id) => `attachment://${id}`),
				{ conversationId: conv }
			)
		).rejects.toThrow(/At most 10/);
		expect(read).not.toHaveBeenCalled();
	});

	it('serves files from the attachment cache, typed by their row', async () => {
		const id = await attach(conv, PNG);
		attachmentCache.set(id, `data:application/octet-stream;base64,${PNG.toString('base64')}`);
		const read = vi.spyOn(fsp.default, 'readFile');
		const { input, sent } = await resolveAttachmentRefs(`attachment://${id}`, {
			conversationId: conv
		});
		expect(input).toBe(`data:image/png;base64,${PNG.toString('base64')}`);
		expect(sent).toEqual([{ id, bytes: PNG.length }]);
		expect(read).not.toHaveBeenCalled();
	});
});
