import { requireUser } from '$lib/server/auth/guards.js';
import { getDb } from '$lib/server/db/index.js';
import { findRoleModel } from '$lib/server/db/repo/models.js';
import { getUserSettings } from '$lib/server/db/repo/user-settings.js';
import { legacyPreferenceNotes } from '$lib/server/memory/legacyPreferences.js';
import { learnedPreferencesBody } from '$lib/server/memory/preferencesPrompt.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	const user = requireUser(locals);
	const db = getDb();
	return {
		settings: getUserSettings(db, user.id),
		/** Read-aloud uses the Text to speech default; otherwise the browser's voice. */
		serverTts: findRoleModel(db, 'text-to-speech') !== undefined,
		/** The learned preferences exactly as chats get them ('' when there are none). */
		learnedPreferences: await learnedPreferencesBody(user.id),
		/** Older notes under preferences/ that chats don't get until cleanup folds them in. */
		legacyPreferenceNotes: (await legacyPreferenceNotes(user.id)).length
	};
};
