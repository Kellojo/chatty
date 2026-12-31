import { requireAdmin } from '$lib/server/auth/guards.js';
import { getDb } from '$lib/server/db/index.js';
import { listAaModels } from '$lib/server/db/repo/aa-models.js';
import { listModels, toPublic as modelToPublic } from '$lib/server/db/repo/models.js';
import { getKeyInfo, getStatus } from '$lib/server/benchmarks/artificial-analysis.js';
import { matchScores } from '$lib/server/benchmarks/match.js';
import { getMapsInfo } from '$lib/server/maps/service.js';
import { getPresidioInfo, loadPresidioInfo } from '$lib/server/privacy/presidio.js';
import { getRenderInfo, loadCredits } from '$lib/server/scrape/service.js';
import { orStream } from '$lib/server/streaming.js';
import { getWebSearchInfo } from '$lib/server/websearch/service.js';
import type { PageServerLoad } from './$types';

/** Third-party services Chatty pulls data from; one entry per service as more are added. */
export const load: PageServerLoad = async ({ locals }) => {
	requireAdmin(locals);
	const db = getDb();
	const key = getKeyInfo(db);
	const models = listModels(db).map(modelToPublic);
	const matched = key.source ? Object.keys(matchScores(models, listAaModels(db))).length : 0;
	// Both ask the service itself: streamed when it is slow or down.
	const [presidio, credits] = await Promise.all([
		orStream(loadPresidioInfo(db)),
		orStream(loadCredits(db))
	]);
	return {
		artificialAnalysis: {
			aa: { key, status: getStatus(db) },
			matched,
			total: models.length
		},
		webSearch: getWebSearchInfo(db),
		maps: getMapsInfo(db),
		/** What is known without asking Presidio, to show meanwhile. */
		presidio: getPresidioInfo(db),
		presidioChecked: presidio.value,
		render: getRenderInfo(db),
		firecrawlCredits: credits.value
	};
};
