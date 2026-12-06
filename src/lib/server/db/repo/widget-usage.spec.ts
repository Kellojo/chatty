import { beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type Db } from '../index.js';
import { createConversation } from './conversations.js';
import {
	createMessage,
	deleteMessage,
	finalizeInterruptedMessages,
	updateMessage
} from './messages.js';
import { backfillWidgetUsage, widgetReplyCount, widgetUsageStats } from './widget-usage.js';

let db: Db;
let conversationId: string;

const reply = (body: string) => [
	{ type: 'text', text: `Here you go:\n\n\`\`\`openui\n${body}\n\`\`\`` }
];
const WEATHER = 'root = Col([t, t2])\nt = Text("Sunny")\nt2 = Text("Warm")';

function rows(messageId: string) {
	return db
		.prepare(
			'SELECT component, uses, errors FROM message_widget_usage WHERE message_id = ? ORDER BY component'
		)
		.all(messageId);
}

beforeEach(() => {
	db = openDatabase(':memory:');
	for (const id of ['u1', 'u2'])
		db.prepare(
			`INSERT INTO "user" (id, email, name, "emailVerified", "createdAt", "updatedAt", role)
			 VALUES (?, ?, ?, 0, 0, 0, 'user')`
		).run(id, `${id}@x.y`, id);
	conversationId = createConversation(db, 'u1').id;
});

describe('recording on save', () => {
	it('records a settled assistant reply, not user messages or partial replies', () => {
		const user = createMessage(db, { conversationId, role: 'user', parts: reply(WEATHER) });
		const partial = createMessage(db, {
			conversationId,
			role: 'assistant',
			parts: reply(WEATHER),
			status: 'partial'
		});
		const done = createMessage(db, { conversationId, role: 'assistant', parts: reply(WEATHER) });
		expect(rows(user.id)).toEqual([]);
		expect(rows(partial.id)).toEqual([]);
		expect(rows(done.id)).toEqual([
			{ component: 'Col', uses: 1, errors: 0 },
			{ component: 'Text', uses: 2, errors: 0 }
		]);
	});

	it('records once a streamed reply settles, and replaces counts on rewrite', () => {
		const msg = createMessage(db, {
			conversationId,
			role: 'assistant',
			parts: [],
			status: 'partial'
		});
		updateMessage(db, msg.id, { parts: reply(WEATHER) });
		expect(rows(msg.id)).toEqual([]);
		updateMessage(db, msg.id, { status: 'complete' });
		expect(rows(msg.id)).toHaveLength(2);
		updateMessage(db, msg.id, { parts: [{ type: 'text', text: 'No UI after all' }] });
		expect(rows(msg.id)).toEqual([]);
	});

	it('records interrupted replies when they are settled at startup', () => {
		const msg = createMessage(db, {
			conversationId,
			role: 'assistant',
			parts: reply(WEATHER),
			status: 'partial'
		});
		finalizeInterruptedMessages(db);
		expect(rows(msg.id)).toHaveLength(2);
	});

	it('drops the counts with the message', () => {
		const msg = createMessage(db, { conversationId, role: 'assistant', parts: reply(WEATHER) });
		deleteMessage(db, msg.id);
		expect(rows(msg.id)).toEqual([]);
	});
});

describe('backfillWidgetUsage', () => {
	it('scans queued replies once, in batches', () => {
		const ids = [1, 2, 3].map(
			(i) =>
				createMessage(db, { conversationId, role: 'assistant', parts: reply(WEATHER), id: `m${i}` })
					.id
		);
		// As if saved before 0098: no counts, queued by the migration.
		db.prepare('DELETE FROM message_widget_usage').run();
		for (const id of ids)
			db.prepare('INSERT INTO message_widget_usage_backfill (message_id) VALUES (?)').run(id);

		expect(backfillWidgetUsage(db, 2)).toBe(2);
		expect(backfillWidgetUsage(db, 2)).toBe(1);
		expect(backfillWidgetUsage(db, 2)).toBe(0);
		for (const id of ids) expect(rows(id)).toHaveLength(2);
	});
});

describe('widgetUsageStats', () => {
	it('aggregates per component for one user within the range', () => {
		createMessage(db, {
			conversationId,
			role: 'assistant',
			parts: reply(WEATHER),
			createdAt: 1000
		});
		createMessage(db, {
			conversationId,
			role: 'assistant',
			parts: reply('root = Col([Text("x"), Weather("bad")])'),
			createdAt: 2000
		});
		const other = createConversation(db, 'u2').id;
		createMessage(db, { conversationId: other, role: 'assistant', parts: reply(WEATHER) });

		expect(widgetUsageStats(db, { userId: 'u1' })).toEqual([
			{ component: 'Text', messages: 2, uses: 3, errors: 0, lastUsedAt: 2000 },
			{ component: 'Col', messages: 2, uses: 2, errors: 0, lastUsedAt: 2000 },
			{ component: 'Weather', messages: 1, uses: 0, errors: 1, lastUsedAt: 2000 }
		]);
		expect(widgetUsageStats(db, { userId: 'u1', from: 1500 }).map((s) => s.messages)).toEqual([
			1, 1, 1
		]);
		expect(widgetReplyCount(db, { userId: 'u1' })).toBe(2);
		expect(widgetReplyCount(db, { userId: 'u1', to: 1500 })).toBe(1);
	});
});
