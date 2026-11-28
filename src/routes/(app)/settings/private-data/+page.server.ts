import { requireUser } from '$lib/server/auth/guards.js';
import { getDb } from '$lib/server/db/index.js';
import { getUserSettings } from '$lib/server/db/repo/user-settings.js';
import { findRoleModel } from '$lib/server/db/repo/models.js';
import { getProvider } from '$lib/server/db/repo/providers.js';
import { chatCheckStatus } from '$lib/server/privacy/chat-check.js';
import { canClassify } from '$lib/server/privacy/classify.js';
import {
	CHAT_CHECK_TIMEOUT,
	chatCheckTimeoutMs,
	isChatDetectionEnabled,
	isPrivateDataEnabled
} from '$lib/server/privacy/feature.js';
import { trustedProviderNames } from '$lib/server/privacy/status.js';
import type { PageServerLoad } from './$types';

/**
 * Everything about private data in one place: the admin's switch for the
 * instance, and each user's own preference once it's on.
 */
export const load: PageServerLoad = ({ locals }) => {
	const user = requireUser(locals);
	const db = getDb();
	const available = canClassify(db);
	const checker = available ? findRoleModel(db, 'decisions') : undefined;
	return {
		isAdmin: (user as { role?: string }).role === 'admin',
		privateDataEnabled: isPrivateDataEnabled(db),
		privateByDefault: getUserSettings(db, user.id).privateByDefault,
		/** Named in the diagram; no secret, the model picker shows provider names too. */
		trustedProviders: trustedProviderNames(db),
		/** The automatic check of public chats: settings for admins, what it means for everyone. */
		chatDetection: {
			enabled: isChatDetectionEnabled(db),
			/** A Decisions model that only reaches trusted providers; the check needs one. */
			available,
			/** The model that runs the checks, e.g. "laya (LM Studio)"; null when none may. */
			model: checker
				? `${checker.display_name || checker.model_id} (${getProvider(db, checker.provider_id)?.name ?? 'unknown provider'})`
				: null,
			timeoutMs: chatCheckTimeoutMs(db),
			timeoutLimits: { min: CHAT_CHECK_TIMEOUT.min, max: CHAT_CHECK_TIMEOUT.max },
			/** This user's chats it marked private. */
			markedChats: (
				db
					.prepare(
						'SELECT COUNT(*) AS n FROM conversations WHERE user_id = ? AND private_auto = 1 AND deleted_at IS NULL'
					)
					.get(user.id) as { n: number }
			).n,
			...chatCheckStatus()
		}
	};
};
