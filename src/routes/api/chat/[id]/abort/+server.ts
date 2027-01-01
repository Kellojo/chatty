import { error, json } from '@sveltejs/kit';
import { stopCodingAgentRun } from '$lib/server/agents/coding-runs.js';
import { requireUser } from '$lib/server/auth/guards.js';
import { abortStream } from '$lib/server/chat/streams.js';
import { getDb } from '$lib/server/db/index.js';
import { getRunningAgentRunByConversation } from '$lib/server/db/repo/agent-runs.js';
import { getConversation } from '$lib/server/db/repo/conversations.js';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = ({ locals, params }) => {
	const user = requireUser(locals);
	const db = getDb();
	if (!getConversation(db, user.id, params.id)) {
		error(404, { message: 'Conversation not found' });
	}
	// Stopping a coding agent's run here is the same as stopping it from its run list.
	const run = getRunningAgentRunByConversation(db, params.id);
	const stopped = run !== undefined && stopCodingAgentRun(run.id, db);
	return json({ aborted: stopped || abortStream(params.id) });
};
