import { json } from '@sveltejs/kit';
import { requireUser } from '$lib/server/auth/guards.js';
import { getDb } from '$lib/server/db/index.js';
import { listLatestAgentRuns, listRunningAgentIds } from '$lib/server/db/repo/agent-runs.js';
import { isStoppedRun } from '$lib/agent-labels.js';
import { effectiveEnabled, listAgentOverrides, listAgents } from '$lib/server/db/repo/agents.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ locals }) => {
	const user = requireUser(locals);
	const db = getDb();
	const overrides = listAgentOverrides(db, user.id);
	const agents = listAgents(db, user.id);
	const running = new Set(
		listRunningAgentIds(
			db,
			agents.map((a) => a.id)
		)
	);
	let total = 0;
	for (const a of agents) {
		if (effectiveEnabled(a, overrides) || running.has(a.id)) total++;
	}
	// Agents whose newest run waits on an answer or failed (a run you stopped doesn't
	// count), as their cards show; one running again is back in hand.
	let attention = 0;
	for (const run of listLatestAgentRuns(
		db,
		agents.map((a) => a.id),
		user.id
	)) {
		if (running.has(run.agent_id)) continue;
		const asks = run.status === 'awaiting_input' && !!run.conversation_id;
		const failed = run.status === 'failed' && !isStoppedRun(run);
		if (asks || failed) attention++;
	}
	return json({ running: running.size, total, attention });
};
