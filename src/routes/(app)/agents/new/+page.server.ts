import { requireUser } from '$lib/server/auth/guards.js';
import { getDb } from '$lib/server/db/index.js';
import {
	listCodingEnvironments,
	toPublic as environmentToPublic
} from '$lib/server/db/repo/coding-environments.js';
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

export const load: PageServerLoad = async ({ locals, isDataRequest }) => {
	const user = requireUser(locals);
	const db = getDb();
	return {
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
