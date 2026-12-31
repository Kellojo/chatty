import { beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type Db } from '../index.js';
import {
	MESSAGE_NODES_SQL,
	autoSettleConversations,
	countSettledConversations,
	createConversation,
	getConversation,
	getSidebarConversation,
	listConversations,
	listConversationsSince,
	listUnreadChats,
	listSettledConversations,
	markConversationRead,
	searchConversations,
	searchConversationsRanked,
	searchMatches,
	listSnoozedConversations,
	settleConversation,
	snoozeConversation,
	softDeleteConversation,
	toPublic,
	togglePin,
	unsettleConversation,
	unsnoozeConversation,
	updateConversation,
	wakeDueSnoozes
} from './conversations.js';
import { activateBranch, createMessage } from './messages.js';

let db: Db;

beforeEach(() => {
	db = openDatabase(':memory:');
	db.prepare(
		'INSERT INTO "user" (id, email, name, "emailVerified", "createdAt", "updatedAt", role) VALUES (\'u1\', \'a@b.c\', \'A\', 0, 0, 0, \'user\')'
	).run();
	db.prepare(
		'INSERT INTO "user" (id, email, name, "emailVerified", "createdAt", "updatedAt", role) VALUES (\'u2\', \'d@e.f\', \'D\', 0, 0, 0, \'user\')'
	).run();
});

describe('conversations repo', () => {
	it('lists only own, non-deleted chat conversations, pinned first', () => {
		const a = createConversation(db, 'u1', { title: 'a' });
		const b = createConversation(db, 'u1', { title: 'b' });
		createConversation(db, 'u2', { title: 'other user' });
		createConversation(db, 'u1', { title: 'run', kind: 'agent-run' });
		togglePin(db, 'u1', b.id);
		const list = listConversations(db, 'u1');
		expect(list.map((c) => c.id)).toEqual([b.id, a.id]);
		softDeleteConversation(db, 'u1', a.id);
		expect(listConversations(db, 'u1').map((c) => c.id)).toEqual([b.id]);
	});

	it('listUnreadChats lists unread chats and those whose newest reply failed', () => {
		const failed = createConversation(db, 'u1', { title: 'failed' });
		const ok = createConversation(db, 'u1', { title: 'ok' });
		const recovered = createConversation(db, 'u1', { title: 'retried' });
		const seen = createConversation(db, 'u1', { title: 'seen' });
		const reply = (conversationId: string, status: 'complete' | 'failed', createdAt: number) =>
			createMessage(db, { conversationId, role: 'assistant', parts: [], status, createdAt });
		reply(failed.id, 'failed', 10);
		reply(ok.id, 'complete', 10);
		reply(recovered.id, 'failed', 10);
		reply(recovered.id, 'complete', 20);
		reply(seen.id, 'failed', 10);
		markConversationRead(db, 'u1', seen.id);
		const unread = listUnreadChats(db, 'u1');
		expect(new Set(unread.ids)).toEqual(new Set([failed.id, ok.id, recovered.id]));
		expect(unread.failedIds).toEqual([failed.id]);
		expect(listUnreadChats(db, 'u2')).toEqual({ ids: [], failedIds: [] });
	});

	it('gives list rows a one-line preview of the newest message with text', () => {
		const chat = createConversation(db, 'u1', { title: 'trip' });
		const empty = createConversation(db, 'u1', { title: 'empty' });
		const say = (role: 'user' | 'assistant', text: string, createdAt: number) =>
			createMessage(db, {
				conversationId: chat.id,
				role,
				parts: text ? [{ type: 'text', text }] : [],
				createdAt
			});
		say('user', 'Plan a trip', 10);
		say('assistant', '## Day 1\n\nSee **[Belém](https://example.com)** and `tram 28`', 20);
		// A reply still streaming has no text yet: the one before it shows.
		say('assistant', '', 30);
		const previews = Object.fromEntries(
			listConversations(db, 'u1').map((row) => [row.id, toPublic(row).preview])
		);
		expect(previews).toEqual({ [chat.id]: 'Day 1 See Belém and tram 28', [empty.id]: null });
		// Rows read outside the sidebar's lists carry no preview at all.
		expect(toPublic(getConversation(db, 'u1', chat.id)!)).not.toHaveProperty('preview');
	});

	it('marks conversations that have a canvas in the list, sidebar and search rows', () => {
		const plain = createConversation(db, 'u1', { title: 'plain trip' });
		const canvas = createConversation(db, 'u1', { title: 'canvas trip' });
		db.prepare(
			"INSERT INTO boards (id, conversation_id, created_at, updated_at) VALUES ('b1', ?, 0, 0)"
		).run(canvas.id);
		const flags = Object.fromEntries(
			listConversations(db, 'u1').map((row) => [row.id, toPublic(row).hasBoard])
		);
		expect(flags).toEqual({ [plain.id]: false, [canvas.id]: true });
		expect(toPublic(getSidebarConversation(db, 'u1', canvas.id)!).hasBoard).toBe(true);
		expect(
			searchConversations(db, 'u1', 'trip').map((row) => [row.id, toPublic(row).hasBoard])
		).toEqual(
			expect.arrayContaining([
				[plain.id, false],
				[canvas.id, true]
			])
		);
		expect(toPublic(getConversation(db, 'u1', canvas.id)!).hasBoard).toBe(true);
	});

	it('getConversation enforces ownership', () => {
		const c = createConversation(db, 'u1');
		expect(getConversation(db, 'u1', c.id)).toBeDefined();
		expect(getConversation(db, 'u2', c.id)).toBeUndefined();
	});

	it('updateConversation patches fields', () => {
		const c = createConversation(db, 'u1');
		const updated = updateConversation(db, 'u1', c.id, {
			title: 'new',
			memoryEnabled: true,
			maxSteps: 10
		});
		expect(updated!.title).toBe('new');
		expect(updated!.memory_enabled).toBe(1);
		expect(updated!.max_steps).toBe(10);
	});

	it('searchConversations matches title and message content (FTS)', () => {
		const byTitle = createConversation(db, 'u1', { title: 'quarterly budget' });
		const byContent = createConversation(db, 'u1', { title: 'random' });
		createMessage(db, {
			conversationId: byContent.id,
			role: 'user',
			parts: [{ type: 'text', text: 'tell me about the quarterly budget' }]
		});
		createConversation(db, 'u1', { title: 'unrelated' });
		const hits = searchConversations(db, 'u1', 'quarterly');
		expect(new Set(hits.map((c) => c.id))).toEqual(new Set([byTitle.id, byContent.id]));
	});

	it('searchMatches counts message hits and snippets the latest one', () => {
		const chat = createConversation(db, 'u1', { title: 'random' });
		createMessage(db, {
			conversationId: chat.id,
			role: 'user',
			parts: [{ type: 'text', text: 'which voices sound\nleast robotic?' }]
		});
		createMessage(db, {
			conversationId: chat.id,
			role: 'assistant',
			parts: [{ type: 'text', text: 'Kokoro voices load on the first request.' }]
		});
		const titleOnly = createConversation(db, 'u1', { title: 'voice notes' });
		const matches = searchMatches(db, [chat.id, titleOnly.id], 'voic');
		expect(matches.has(titleOnly.id)).toBe(false);
		expect(matches.get(chat.id)).toEqual({
			role: 'assistant',
			count: 2,
			snippet: [
				{ text: 'Kokoro ', hit: false },
				{ text: 'voices', hit: true },
				{ text: ' load on the first request.', hit: false }
			]
		});
	});

	it('searchConversations treats LIKE wildcards literally', () => {
		const pct = createConversation(db, 'u1', { title: 'growth 100% done' });
		createConversation(db, 'u1', { title: 'growth 1000 done' });
		const under = createConversation(db, 'u1', { title: 'snake_case' });
		createConversation(db, 'u1', { title: 'snakeXcase' });
		expect(searchConversations(db, 'u1', '100%').map((c) => c.id)).toEqual([pct.id]);
		expect(searchConversations(db, 'u1', 'snake_case').map((c) => c.id)).toEqual([under.id]);
		expect(searchConversations(db, 'u1', '%').map((c) => c.id)).toEqual([pct.id]);
	});

	it('searchConversations never throws on FTS syntax in user input', () => {
		const c = createConversation(db, 'u1', { title: 'x' });
		createMessage(db, {
			conversationId: c.id,
			role: 'user',
			parts: [{ type: 'text', text: 'near the content of a column' }]
		});
		for (const q of [
			'"',
			'"unbalanced',
			'a AND',
			'OR',
			'NEAR(',
			'content:',
			'*',
			'-',
			'^near',
			'(content',
			"it's",
			'{x y}: z'
		]) {
			expect(() => searchConversations(db, 'u1', q)).not.toThrow();
		}
		expect(searchConversations(db, 'u1', 'NEAR(content').map((h) => h.id)).toEqual([c.id]);
		expect(searchConversations(db, 'u1', 'content:').map((h) => h.id)).toEqual([c.id]);
	});

	it('searchConversations pages with limit and offset', () => {
		const ids = Array.from({ length: 5 }, (_, i) => {
			const c = createConversation(db, 'u1', { title: `topic ${i}` });
			db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ?').run(1000 + i, c.id);
			return c.id;
		});
		expect(searchConversations(db, 'u1', 'topic', { limit: 2 }).map((c) => c.id)).toEqual([
			ids[4],
			ids[3]
		]);
		expect(
			searchConversations(db, 'u1', 'topic', { limit: 2, offset: 4 }).map((c) => c.id)
		).toEqual([ids[0]]);
	});

	it('searchConversations reads message trees from an index, not the messages', () => {
		const plan = db.prepare(`EXPLAIN QUERY PLAN ${MESSAGE_NODES_SQL}`).all('c') as {
			detail: string;
		}[];
		expect(plan.map((p) => p.detail)).toEqual([
			'SEARCH messages USING COVERING INDEX idx_messages_search (conversation_id=?)'
		]);
	});

	it('searchConversations finds the same chats for common and rare words', () => {
		// Above FEW_HITS the hits' conversations aren't looked up first.
		const old = createConversation(db, 'u1', { title: 'old' });
		const say = (conversationId: string, text: string) =>
			createMessage(db, { conversationId, role: 'user', parts: [{ type: 'text', text }] });
		say(old.id, 'common rare');
		db.prepare('UPDATE conversations SET updated_at = 1 WHERE id = ?').run(old.id);
		const busy = createConversation(db, 'u1', { title: 'busy' });
		db.transaction(() => {
			for (let i = 0; i < 1100; i++) say(busy.id, 'common');
		})();
		const none = createConversation(db, 'u1', { title: 'none' });
		say(none.id, 'nothing here');
		expect(searchConversations(db, 'u1', 'common').map((c) => c.id)).toEqual([busy.id, old.id]);
		expect(searchConversations(db, 'u1', 'rare').map((c) => c.id)).toEqual([old.id]);
		expect(searchMatches(db, [busy.id, old.id], 'common').get(busy.id)?.count).toBe(1100);
	});

	it('searchConversations matches message text only on the shown version', () => {
		const c = createConversation(db, 'u1', { title: 'branches' });
		const text = (t: string) => [{ type: 'text', text: t }];
		const original = createMessage(db, {
			conversationId: c.id,
			role: 'user',
			parts: text('original zebra question')
		}).id;
		createMessage(db, { conversationId: c.id, role: 'assistant', parts: text('shared reply') });
		// an edit starts a new version from the root, which becomes the shown one
		const edit = createMessage(db, {
			conversationId: c.id,
			role: 'user',
			parts: text('edited giraffe question'),
			parentId: null
		}).id;
		createMessage(db, { conversationId: c.id, role: 'assistant', parts: text('newer answer') });
		expect(searchConversations(db, 'u1', 'zebra')).toEqual([]);
		expect(searchConversations(db, 'u1', 'giraffe').map((h) => h.id)).toEqual([c.id]);
		expect(searchConversations(db, 'u1', 'shared')).toEqual([]);

		activateBranch(db, c.id, original);
		expect(searchConversations(db, 'u1', 'zebra').map((h) => h.id)).toEqual([c.id]);
		expect(searchConversations(db, 'u1', 'shared').map((h) => h.id)).toEqual([c.id]);
		expect(searchConversations(db, 'u1', 'giraffe')).toEqual([]);
		// title matches don't depend on the version
		expect(searchConversations(db, 'u1', 'branches').map((h) => h.id)).toEqual([c.id]);
		activateBranch(db, c.id, edit);
		expect(searchConversations(db, 'u1', 'giraffe').map((h) => h.id)).toEqual([c.id]);
	});

	it('searchConversations still matches messages of a conversation without a leaf pointer', () => {
		const c = createConversation(db, 'u1');
		createMessage(db, {
			conversationId: c.id,
			role: 'user',
			parts: [{ type: 'text', text: 'okapi' }]
		});
		db.prepare('UPDATE conversations SET active_leaf_id = NULL WHERE id = ?').run(c.id);
		expect(searchConversations(db, 'u1', 'okapi').map((h) => h.id)).toEqual([c.id]);
		expect(searchConversations(db, 'u2', 'okapi')).toEqual([]);
	});

	describe('searchConversationsRanked', () => {
		const say = (conversationId: string, text: string) =>
			createMessage(db, { conversationId, role: 'user', parts: [{ type: 'text', text }] });
		const age = (id: string, updatedAt: number) =>
			db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ?').run(updatedAt, id);

		it('matches words spread over different messages', () => {
			const c = createConversation(db, 'u1', { title: 'ideas' });
			say(c.id, 'which PWA capabilities matter?');
			say(c.id, 'besides notifications, file sharing');
			expect(searchConversations(db, 'u1', 'PWA notifications')).toEqual([]);
			expect(
				searchConversationsRanked(db, 'u1', 'PWA notifications', { includePrivate: true }).map(
					(h) => h.id
				)
			).toEqual([c.id]);
		});

		it('ranks chats covering more words above more recent partial matches', () => {
			const full = createConversation(db, 'u1', { title: 'a' });
			say(full.id, 'the keyboard shortcuts we could add');
			age(full.id, 1000);
			const partial = createConversation(db, 'u1', { title: 'b' });
			say(partial.id, 'press the keyboard key');
			age(partial.id, 2000);
			expect(
				searchConversationsRanked(db, 'u1', 'keyboard shortcuts', { includePrivate: true }).map(
					(h) => h.id
				)
			).toEqual([full.id, partial.id]);
		});

		it('boosts title matches and breaks ties by recency', () => {
			const inBody = createConversation(db, 'u1', { title: 'misc' });
			say(inBody.id, 'some notes on haptics');
			age(inBody.id, 3000);
			const inTitle = createConversation(db, 'u1', { title: 'Add haptics to mobile' });
			age(inTitle.id, 1000);
			const older = createConversation(db, 'u1', { title: 'misc older' });
			say(older.id, 'haptics again');
			age(older.id, 2000);
			expect(
				searchConversationsRanked(db, 'u1', 'haptics', { includePrivate: true }).map((h) => h.id)
			).toEqual([inTitle.id, inBody.id, older.id]);
		});

		it('stems words', () => {
			const c = createConversation(db, 'u1', { title: 'x' });
			say(c.id, 'the request was stuck pending');
			expect(
				searchConversationsRanked(db, 'u1', 'requests stuck', { includePrivate: true }).map(
					(h) => h.id
				)
			).toEqual([c.id]);
			expect(searchConversations(db, 'u1', 'requests').map((h) => h.id)).toEqual([c.id]);
		});

		it("only finds the user's own chats, on the shown version", () => {
			const c = createConversation(db, 'u1', { title: 'x' });
			say(c.id, 'okapi sighting');
			say(createConversation(db, 'u2', { title: 'y' }).id, 'okapi too');
			createMessage(db, {
				conversationId: c.id,
				role: 'user',
				parts: [{ type: 'text', text: 'edited giraffe' }],
				parentId: null
			});
			expect(searchConversationsRanked(db, 'u1', 'okapi', { includePrivate: true })).toEqual([]);
			expect(
				searchConversationsRanked(db, 'u1', 'giraffe okapi', { includePrivate: true }).map(
					(h) => h.id
				)
			).toEqual([c.id]);
		});

		it('never throws on FTS syntax and honours the limit', () => {
			for (let i = 0; i < 3; i++) say(createConversation(db, 'u1', { title: 't' }).id, 'zebra');
			for (const q of ['"', 'OR', 'NEAR(', 'content:', '*', '-', '{x y}: z', '']) {
				expect(() =>
					searchConversationsRanked(db, 'u1', q, { includePrivate: true })
				).not.toThrow();
			}
			expect(
				searchConversationsRanked(db, 'u1', 'zebra', { limit: 2, includePrivate: true })
			).toHaveLength(2);
		});
	});

	it('searchConversations matches a coding task by its project name', () => {
		const task = createConversation(db, 'u1', { title: 'fix the tests' });
		db.prepare(
			`INSERT INTO coding_conversations (conversation_id, project_id, project_title,
			   provider_instance_id, model, runtime_mode, created_at, updated_at)
			 VALUES (?, 'p1', 'kellojo-website', 'codex', 'gpt', 'full-access', 0, 0)`
		).run(task.id);
		createConversation(db, 'u1', { title: 'unrelated' });
		const hits = searchConversations(db, 'u1', 'website');
		expect(hits.map((c) => c.id)).toEqual([task.id]);
		expect(hits[0].coding_project_title).toBe('kellojo-website');
	});

	it('pages with limit and offset', () => {
		const ids = Array.from({ length: 5 }, (_, i) => {
			const c = createConversation(db, 'u1', { title: `c${i}` });
			db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ?').run(1000 + i, c.id);
			return c.id;
		});
		const page1 = listConversations(db, 'u1', { limit: 2 });
		expect(page1.map((c) => c.id)).toEqual([ids[4], ids[3]]);
		const page2 = listConversations(db, 'u1', { limit: 2, offset: 2 });
		expect(page2.map((c) => c.id)).toEqual([ids[2], ids[1]]);
		const page3 = listConversations(db, 'u1', { limit: 2, offset: 4 });
		expect(page3.map((c) => c.id)).toEqual([ids[0]]);
	});
});

describe('settling conversations', () => {
	const DAY = 24 * 60 * 60 * 1000;

	function age(id: string, ms: number, lastReadAt: number | null = null) {
		db.prepare(
			'UPDATE conversations SET created_at = ?, updated_at = ?, last_read_at = ? WHERE id = ?'
		).run(ms, ms, lastReadAt, id);
	}

	it('settles manually, unpins, and hides from the default list', () => {
		const a = createConversation(db, 'u1', { title: 'a' });
		const b = createConversation(db, 'u1', { title: 'b' });
		togglePin(db, 'u1', a.id);
		const settled = settleConversation(db, 'u1', a.id);
		expect(settled!.settled_reason).toBe('manual');
		expect(settled!.settled_at).not.toBeNull();
		expect(settled!.pinned).toBe(0);
		expect(listConversations(db, 'u1').map((c) => c.id)).toEqual([b.id]);
		expect(listSettledConversations(db, 'u1').map((c) => c.id)).toEqual([a.id]);
		expect(countSettledConversations(db, 'u1')).toBe(1);
		// Still directly accessible and visible to time-based lookups.
		expect(getConversation(db, 'u1', a.id)).toBeDefined();
		expect(
			listConversationsSince(db, 'u1', 0, { includePrivate: true }).map((c) => c.id)
		).toContain(a.id);
	});

	it("does not settle another user's conversation", () => {
		const c = createConversation(db, 'u1');
		expect(settleConversation(db, 'u2', c.id)).toBeUndefined();
		expect(getConversation(db, 'u1', c.id)!.settled_at).toBeNull();
	});

	it('un-settles and records a look so it is not instantly re-settled', () => {
		const c = createConversation(db, 'u1');
		age(c.id, 1000);
		settleConversation(db, 'u1', c.id);
		const before = Date.now();
		const row = unsettleConversation(db, 'u1', c.id);
		expect(row!.settled_at).toBeNull();
		expect(row!.settled_reason).toBeNull();
		expect(row!.last_read_at).toBeGreaterThanOrEqual(before);
		expect(autoSettleConversations(db, { cutoffMs: before - DAY }).size).toBe(0);
		expect(listConversations(db, 'u1').map((r) => r.id)).toEqual([c.id]);
	});

	it('lists settled conversations newest-settled first with paging', () => {
		const ids = Array.from({ length: 3 }, (_, i) => {
			const c = createConversation(db, 'u1', { title: `c${i}` });
			settleConversation(db, 'u1', c.id);
			db.prepare('UPDATE conversations SET settled_at = ? WHERE id = ?').run(1000 + i, c.id);
			return c.id;
		});
		expect(listSettledConversations(db, 'u1', { limit: 2 }).map((c) => c.id)).toEqual([
			ids[2],
			ids[1]
		]);
		expect(listSettledConversations(db, 'u1', { limit: 2, offset: 2 }).map((c) => c.id)).toEqual([
			ids[0]
		]);
		expect(countSettledConversations(db, 'u2')).toBe(0);
	});

	it('auto-settles idle chats with reason auto, grouped by user', () => {
		const now = Date.now();
		const old1 = createConversation(db, 'u1', { title: 'old1' });
		const old2 = createConversation(db, 'u2', { title: 'old2' });
		const fresh = createConversation(db, 'u1', { title: 'fresh' });
		age(old1.id, now - 10 * DAY);
		age(old2.id, now - 10 * DAY);
		const result = autoSettleConversations(db, { cutoffMs: now - 7 * DAY });
		expect(result.get('u1')).toEqual([old1.id]);
		expect(result.get('u2')).toEqual([old2.id]);
		const row = getConversation(db, 'u1', old1.id)!;
		expect(row.settled_reason).toBe('auto');
		expect(row.settled_at).not.toBeNull();
		expect(getConversation(db, 'u1', fresh.id)!.settled_at).toBeNull();
		// Already settled conversations are not settled again.
		expect(autoSettleConversations(db, { cutoffMs: now - 7 * DAY }).size).toBe(0);
	});

	it('exempts pinned, excluded, recently read, deleted and non-chat conversations', () => {
		const now = Date.now();
		const old = now - 10 * DAY;
		const pinned = createConversation(db, 'u1', { title: 'pinned' });
		togglePin(db, 'u1', pinned.id);
		const streaming = createConversation(db, 'u1', { title: 'streaming' });
		const recentlyRead = createConversation(db, 'u1', { title: 'read' });
		const deleted = createConversation(db, 'u1', { title: 'deleted' });
		const run = createConversation(db, 'u1', { title: 'run', kind: 'agent-run' });
		for (const c of [pinned, streaming, recentlyRead, deleted, run]) age(c.id, old);
		markConversationRead(db, 'u1', recentlyRead.id);
		softDeleteConversation(db, 'u1', deleted.id);
		const result = autoSettleConversations(db, {
			cutoffMs: now - 7 * DAY,
			excludeIds: [streaming.id]
		});
		expect(result.size).toBe(0);
		expect(countSettledConversations(db, 'u1')).toBe(0);
	});

	it('search includes settled conversations and exposes settled_at', () => {
		const c = createConversation(db, 'u1', { title: 'quarterly report' });
		settleConversation(db, 'u1', c.id);
		const hits = searchConversations(db, 'u1', 'quarterly');
		expect(hits.map((h) => h.id)).toEqual([c.id]);
		expect(hits[0].settled_at).not.toBeNull();
	});

	describe('snooze', () => {
		const HOUR = 60 * 60 * 1000;

		it('hides a snoozed chat from the active list until it wakes, and unpins it', () => {
			const now = Date.now();
			const a = createConversation(db, 'u1', { title: 'a' });
			const b = createConversation(db, 'u1', { title: 'b' });
			togglePin(db, 'u1', a.id);
			const row = snoozeConversation(db, 'u1', a.id, now + HOUR, now)!;
			expect(row.pinned).toBe(0);
			expect(row.snoozed_at).toBe(now);
			expect(listConversations(db, 'u1', { now }).map((c) => c.id)).toEqual([b.id]);
			expect(listSnoozedConversations(db, 'u1', { now }).map((c) => c.id)).toEqual([a.id]);
			// Past its time it shows again even before the waker runs.
			expect(listConversations(db, 'u1', { now: now + 2 * HOUR }).map((c) => c.id)).toContain(a.id);
			expect(listSnoozedConversations(db, 'u1', { now: now + 2 * HOUR })).toEqual([]);
		});

		it('wakes due snoozes, sorting them as activity at their wake time', () => {
			const now = Date.now();
			const a = createConversation(db, 'u1', { title: 'a' });
			const b = createConversation(db, 'u1', { title: 'b' });
			const c = createConversation(db, 'u2', { title: 'c' });
			db.prepare('UPDATE conversations SET updated_at = ?').run(now - DAY);
			db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ?').run(now - HOUR, b.id);
			snoozeConversation(db, 'u1', a.id, now - 1000, now - DAY);
			snoozeConversation(db, 'u2', c.id, now + HOUR, now);
			const woken = wakeDueSnoozes(db, now);
			expect([...woken]).toEqual([['u1', [a.id]]]);
			const row = getConversation(db, 'u1', a.id)!;
			expect(row.snoozed_until).toBeNull();
			expect(row.woke_at).toBe(now - 1000);
			expect(listConversations(db, 'u1', { now }).map((r) => r.id)).toEqual([a.id, b.id]);
			expect(getConversation(db, 'u2', c.id)!.snoozed_until).toBe(now + HOUR);
		});

		it('ends early on unsnooze, pin and settle', () => {
			const now = Date.now();
			const c = createConversation(db, 'u1');
			snoozeConversation(db, 'u1', c.id, now + HOUR, now);
			expect(unsnoozeConversation(db, 'u1', c.id, now + 5)).toBe(true);
			expect(getConversation(db, 'u1', c.id)!.woke_at).toBe(now + 5);
			expect(unsnoozeConversation(db, 'u1', c.id)).toBe(false);

			snoozeConversation(db, 'u1', c.id, now + HOUR, now);
			togglePin(db, 'u1', c.id);
			expect(getConversation(db, 'u1', c.id)!.snoozed_until).toBeNull();

			snoozeConversation(db, 'u1', c.id, now + HOUR, now);
			settleConversation(db, 'u1', c.id);
			expect(getConversation(db, 'u1', c.id)!.snoozed_until).toBeNull();
		});

		it('refuses to snooze a settled chat, and does not auto-settle a snoozed one', () => {
			const now = Date.now();
			const settled = createConversation(db, 'u1');
			settleConversation(db, 'u1', settled.id);
			expect(snoozeConversation(db, 'u1', settled.id, now + HOUR)!.snoozed_until).toBeNull();

			const snoozed = createConversation(db, 'u1');
			age(snoozed.id, now - 10 * DAY);
			snoozeConversation(db, 'u1', snoozed.id, now + 30 * DAY, now - 10 * DAY);
			expect(autoSettleConversations(db, { cutoffMs: now - 7 * DAY }).size).toBe(0);
		});
	});
});
