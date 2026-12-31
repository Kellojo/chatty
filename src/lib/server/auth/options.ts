import type { BetterAuthOptions } from 'better-auth';
import { genericOAuth } from 'better-auth/plugins';
import { config } from '../config.js';
import { getAppSecret } from '../crypto.js';
import { getDb, type Db } from '../db/index.js';
import { createLogger } from '../logger.js';

const log = createLogger('auth');

const oidc =
	config.OIDC_ISSUER && config.OIDC_CLIENT_ID && config.OIDC_CLIENT_SECRET
		? {
				providerId: 'oidc',
				discoveryUrl: `${config.OIDC_ISSUER.replace(/\/$/, '')}/.well-known/openid-configuration`,
				clientId: config.OIDC_CLIENT_ID,
				clientSecret: config.OIDC_CLIENT_SECRET,
				scopes: config.OIDC_SCOPES.split(' ')
			}
		: null;

/**
 * Makes `userId` an admin iff it is the earliest-inserted user and no admin
 * exists yet. A single statement in a transaction: SQLite serializes writers,
 * so only one of several concurrent first signups can win.
 */
export function promoteFirstUser(db: Db, userId: string): boolean {
	return db.transaction(
		() =>
			db
				.prepare(
					`UPDATE "user" SET role = 'admin'
					 WHERE id = ?
					   AND rowid = (SELECT MIN(rowid) FROM "user")
					   AND NOT EXISTS (SELECT 1 FROM "user" WHERE role = 'admin')`
				)
				.run(userId).changes > 0
	)();
}

/**
 * Queues the welcome flow for a new account. Never fails the signup: without
 * the setting the user just starts in the app (and can replay the tour later).
 */
export async function markForOnboarding(db: Db, userId: string): Promise<void> {
	try {
		// Loaded on first use: the repo pulls in `$lib` modules, which the
		// better-auth CLI (scripts/auth-cli.ts) importing this file can't resolve.
		const { startOnboarding } = await import('../db/repo/user-settings.js');
		startOnboarding(db, userId);
	} catch (e) {
		log.error('could not queue onboarding', { userId, error: String(e) });
	}
}

export function authOptions(): BetterAuthOptions {
	return {
		appName: 'Chatty',
		...(config.ORIGIN ? { baseURL: config.ORIGIN } : {}),
		secret: getAppSecret(),
		database: getDb(),
		emailAndPassword: {
			enabled: config.ENABLE_PASSWORD_LOGIN && !config.OIDC_ONLY,
			disableSignUp: !config.ENABLE_SIGNUP || config.OIDC_ONLY
		},
		// The identity provider's tokens (older plain ones are replaced at the next sign-in).
		account: { encryptOAuthTokens: true },
		user: {
			additionalFields: {
				role: { type: 'string', defaultValue: 'user', input: false }
			}
		},
		databaseHooks: {
			user: {
				create: {
					// Promote after the insert, in one conditional UPDATE, so two
					// simultaneous first signups can't both see an empty table.
					after: async (user) => {
						const db = getDb();
						if (config.AUTO_PROMOTE_FIRST_USER) promoteFirstUser(db, user.id);
						await markForOnboarding(db, user.id);
					}
				}
			}
		},
		plugins: [...(oidc ? [genericOAuth({ config: [oidc] })] : [])]
	};
}
