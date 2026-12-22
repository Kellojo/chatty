// Which OpenUI components assistant replies use (migration 0098). Rows are
// written when a reply's text settles (messages.ts), one per component.

import { scanOpenUIUsage } from '$lib/openui/usage.js';
import { createLogger } from '$lib/server/logger.js';
import type { Db } from '../index.js';

const log = createLogger('widget-usage');

/**
 * Records the components the reply's text parts use (each renders as its own
 * markdown), replacing what was recorded for it before.
 */
export function recordWidgetUsage(db: Db, messageId: string, parts: unknown[]): void {
	const totals = new Map<string, { uses: number; errors: number }>();
	try {
		for (const text of textPartTexts(parts)) {
			for (const [name, usage] of scanOpenUIUsage(text)) {
				const total = totals.get(name) ?? { uses: 0, errors: 0 };
				total.uses += usage.uses;
				total.errors += usage.errors;
				totals.set(name, total);
			}
		}
	} catch (e) {
		// Counting is a statistic: it must never fail the save it runs in.
		log.warn('Could not count widget usage', {
			messageId,
			message: e instanceof Error ? e.message : String(e)
		});
		return;
	}
	const insert = db.prepare(
		'INSERT INTO message_widget_usage (message_id, component, uses, errors) VALUES (?, ?, ?, ?)'
	);
	db.transaction(() => {
		db.prepare('DELETE FROM message_widget_usage WHERE message_id = ?').run(messageId);
		for (const [name, { uses, errors }] of totals) insert.run(messageId, name, uses, errors);
	})();
}

/** The text of each text part (what `extractText` in messages.ts joins). */
function textPartTexts(parts: unknown[]): string[] {
	return parts.flatMap((p) =>
		typeof p === 'object' && p !== null && (p as { type?: unknown }).type === 'text'
			? [String((p as { text?: unknown }).text ?? '')]
			: []
	);
}

/**
 * Scans up to `limit` replies saved before usage was recorded (queued by the
 * migration). Returns how many it scanned; 0 once the queue is empty.
 */
export function backfillWidgetUsage(db: Db, limit = 200): number {
	// CROSS JOIN: start from the queue. It is usually empty, and the planner would
	// otherwise read every message to find that out.
	const rows = db
		.prepare(
			`SELECT b.message_id AS id, m.parts FROM message_widget_usage_backfill b
			 CROSS JOIN messages m ON m.id = b.message_id LIMIT ?`
		)
		.all(limit) as { id: string; parts: string }[];
	const done = db.prepare('DELETE FROM message_widget_usage_backfill WHERE message_id = ?');
	db.transaction(() => {
		for (const row of rows) {
			let parts: unknown[] = [];
			try {
				parts = JSON.parse(row.parts) as unknown[];
			} catch {
				// Unreadable parts have nothing to count.
			}
			recordWidgetUsage(db, row.id, parts);
			done.run(row.id);
		}
	})();
	return rows.length;
}

export interface WidgetUsageStat {
	component: string;
	/** Replies that use it. */
	messages: number;
	/** Calls of it across those replies. */
	uses: number;
	/** Calls of it the parser dropped or flagged. */
	errors: number;
	lastUsedAt: number;
}

/**
 * Per-component usage in the user's replies created within [from, to], most used first.
 * CROSS JOIN here and below: start from the replies with widgets, not from every message.
 */
export function widgetUsageStats(
	db: Db,
	opts: { userId: string; from?: number; to?: number }
): WidgetUsageStat[] {
	return db
		.prepare(
			`SELECT u.component, COUNT(*) AS messages, SUM(u.uses) AS uses, SUM(u.errors) AS errors,
			   MAX(m.created_at) AS lastUsedAt
			 FROM message_widget_usage u
			 CROSS JOIN messages m ON m.id = u.message_id
			 CROSS JOIN conversations c ON c.id = m.conversation_id
			 WHERE c.user_id = ? AND m.created_at >= ? AND m.created_at <= ?
			 GROUP BY u.component
			 ORDER BY messages DESC, uses DESC, u.component`
		)
		.all(opts.userId, opts.from ?? 0, opts.to ?? Number.MAX_SAFE_INTEGER) as WidgetUsageStat[];
}

/** How many of the user's replies within [from, to] contain any OpenUI component. */
export function widgetReplyCount(
	db: Db,
	opts: { userId: string; from?: number; to?: number }
): number {
	return (
		db
			.prepare(
				`SELECT COUNT(DISTINCT u.message_id) AS n
				 FROM message_widget_usage u
				 CROSS JOIN messages m ON m.id = u.message_id
				 CROSS JOIN conversations c ON c.id = m.conversation_id
				 WHERE c.user_id = ? AND m.created_at >= ? AND m.created_at <= ?`
			)
			.get(opts.userId, opts.from ?? 0, opts.to ?? Number.MAX_SAFE_INTEGER) as { n: number }
	).n;
}
