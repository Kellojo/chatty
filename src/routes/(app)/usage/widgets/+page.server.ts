import { requireUser } from '$lib/server/auth/guards.js';
import { getDb } from '$lib/server/db/index.js';
import { widgetReplyCount, widgetUsageStats } from '$lib/server/db/repo/widget-usage.js';
import { openuiComponentReach, openuiLibrary } from '$lib/openui/library.js';
import { firstPaygRequest, usageWindow } from '../usage-data.server.js';
import type { PageServerLoad } from './$types';

/** Shown first: the widgets are what this tab is mostly for. */
const LEAD_GROUP = 'Widgets';
/** Components the model wrote that the library doesn't have. */
const UNKNOWN_GROUP = 'Not in the library';

export const load: PageServerLoad = ({ locals, url }) => {
	const user = requireUser(locals);
	const db = getDb();
	const window = usageWindow(url, Date.now(), firstPaygRequest(db, user.id));
	const range = { userId: user.id, from: window.fromMs, to: window.toMs };
	const stats = widgetUsageStats(db, range);
	const byName = new Map(stats.map((s) => [s.component, s]));

	const libraryGroups = [...(openuiLibrary.componentGroups ?? [])].sort(
		(a, b) => Number(b.name === LEAD_GROUP) - Number(a.name === LEAD_GROUP)
	);
	const grouped = new Set<string>();
	const groups = libraryGroups.map((g) => {
		for (const name of g.components) grouped.add(name);
		return {
			name: g.name,
			rows: stats
				.filter((s) => g.components.includes(s.component))
				.map((s) => ({ ...s, reach: openuiComponentReach(s.component) ?? null })),
			unused: g.components.filter((name) => !byName.has(name))
		};
	});
	const unknown = stats.filter((s) => !grouped.has(s.component));
	if (unknown.length > 0)
		groups.push({
			name: UNKNOWN_GROUP,
			rows: unknown.map((s) => ({ ...s, reach: null })),
			unused: []
		});

	return {
		rangeLabel: window.label,
		now: window.now,
		replies: widgetReplyCount(db, range),
		totals: {
			components: stats.filter((s) => s.uses > 0).length,
			uses: stats.reduce((sum, s) => sum + s.uses, 0),
			errors: stats.reduce((sum, s) => sum + s.errors, 0)
		},
		groups
	};
};
