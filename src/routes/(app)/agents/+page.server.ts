import { requireUser } from '$lib/server/auth/guards.js';
import { getDb } from '$lib/server/db/index.js';
import {
	listRecentAgentRuns,
	listRunningAgentIds,
	toPublic as runToPublic
} from '$lib/server/db/repo/agent-runs.js';
import {
	listAgentOverrides,
	listAgents,
	toPublicWithOverrides
} from '$lib/server/db/repo/agents.js';
import { getTimeFormat } from '$lib/server/db/repo/user-settings.js';
import type { PageServerLoad } from './$types';

/** How many past runs each agent card shows as a strip. */
const RECENT_RUNS = 12;

export const load: PageServerLoad = ({ locals }) => {
	const user = requireUser(locals);
	const db = getDb();
	const agents = listAgents(db, user.id);
	const overrides = listAgentOverrides(db, user.id);
	const ids = agents.map((a) => a.id);
	/** Each agent's newest runs for this user, newest first, keyed by agent id. */
	const recentRuns: Record<string, ReturnType<typeof runToPublic>[]> = {};
	for (const row of listRecentAgentRuns(db, ids, user.id, RECENT_RUNS)) {
		(recentRuns[row.agent_id] ??= []).push(runToPublic(row));
	}
	return {
		agents: agents.map((agent) => toPublicWithOverrides(agent, overrides)),
		runningAgentIds: listRunningAgentIds(db, ids),
		recentRuns,
		timeFormat: getTimeFormat(db, user.id)
	};
};
