import type { CodingTaskDiff as TaskDiff } from '$lib/coding-diff.js';

/** How long a read of the task's diff is reused, e.g. while clicking through a checkpoint's files. */
const DIFF_TTL_MS = 15_000;
// A plain cache, not reactive state: each viewer awaits the promise it gets.
const diffs = new Map<string, { at: number; diff: Promise<TaskDiff | null> }>();

/** Forgets the task's cached diff, e.g. when a run just changed files. */
export function forgetTaskDiff(conversationId: string): void {
	diffs.delete(conversationId);
}

/** The task's diff; it only marks changes, so a failure leaves the viewer working (null). */
export function taskDiff(conversationId: string, fresh = false): Promise<TaskDiff | null> {
	const cached = diffs.get(conversationId);
	if (cached && !fresh && Date.now() - cached.at < DIFF_TTL_MS) return cached.diff;
	const diff = fetch(`/api/coding/tasks/${encodeURIComponent(conversationId)}/diff`)
		.then((res) => (res.ok ? (res.json() as Promise<TaskDiff>) : null))
		.catch(() => null);
	const now = Date.now();
	for (const [id, entry] of diffs) if (now - entry.at >= DIFF_TTL_MS) diffs.delete(id);
	diffs.set(conversationId, { at: now, diff });
	// A failed read isn't kept, so the next open tries again.
	void diff.then((d) => {
		if (d === null && diffs.get(conversationId)?.diff === diff) diffs.delete(conversationId);
	});
	return diff;
}
