import { error } from '@sveltejs/kit';
import { requireUser } from '$lib/server/auth/guards.js';
import { getDb } from '$lib/server/db/index.js';
import {
	listCodingEnvironments,
	toPublic as environmentToPublic
} from '$lib/server/db/repo/coding-environments.js';
import { getAgent, listAgentOverrides, toPublicWithOverrides } from '$lib/server/db/repo/agents.js';
import {
	listEnabledModelMappings,
	toPublic as mappingToPublic
} from '$lib/server/db/repo/model-mappings.js';
import { modelCatalogInfo } from '$lib/server/llm/model-catalog.js';
import { orStream } from '$lib/server/streaming.js';
import { listToolInfo } from '$lib/server/tools/registry.js';
import { getTimeFormat } from '$lib/server/db/repo/user-settings.js';
import { config } from '$lib/server/config.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params, isDataRequest }) => {
	const user = requireUser(locals);
	const db = getDb();
	const agent = getAgent(db, params.id);
	if (!agent || (agent.user_id !== null && agent.user_id !== user.id)) {
		error(404, { message: 'Agent not found' });
	}
	return {
		agent: toPublicWithOverrides(agent, listAgentOverrides(db, user.id)),
		// The models themselves only on a full page load; see model-catalog.
		modelCatalog: modelCatalogInfo(isDataRequest),
		mappings: listEnabledModelMappings(db).map(mappingToPublic),
		// Streamed when an MCP server takes its time to connect.
		tools: (await orStream(listToolInfo(user.id))).value,
		codingEnvironments: listCodingEnvironments(db, user.id)
			.filter((row) => row.enabled === 1)
			.map(environmentToPublic),
		timeFormat: getTimeFormat(db, user.id),
		/** Schedules run in the server time zone. */
		timeZone: config.TZ
	};
};
