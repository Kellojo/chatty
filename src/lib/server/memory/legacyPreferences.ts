import type { Db } from '../db/index.js';
import {
	getLegacyPreferencesCleanup,
	getStrictMemoryPrivacy,
	setLegacyPreferencesCleanup
} from '../db/repo/user-settings.js';
import { MEMORY_CLEANUP_AGENT } from '../agents/builtin.js';
import { builtinAgentId, requestMemoryCleanup } from '../agents/events.js';
import { createLogger } from '../logger.js';
import { listConceptPaths, readConcept } from './bundle.js';

/**
 * Older bundles keep preferences as separate notes under `preferences/`;
 * chats only get user/preferences.md. The memory cleanup agent folds them in
 * (its prompt says how), so this only asks it to run, once a day at most,
 * until the folder holds no public note or three cleanups have run.
 */

const LEGACY_FOLDER = 'preferences';
/** Successful cleanups (public pass) after the first request before giving up. */
export const MAX_LEGACY_CLEANUP_ATTEMPTS = 3;
/** Minimum gap between requests: restarts and reloads don't ask again. */
export const LEGACY_CLEANUP_REQUEST_GAP_MS = 20 * 60 * 60 * 1000;

const log = createLogger('memory');

/**
 * Public notes under `preferences/`. Private ones are left alone: the public
 * pass can't read them, and their content mustn't reach the public note.
 */
export async function legacyPreferenceNotes(userId: string): Promise<string[]> {
	const paths = await listConceptPaths('user', userId, LEGACY_FOLDER);
	const notes: string[] = [];
	for (const path of paths) {
		const concept = await readConcept('user', userId, path);
		if (concept && !concept.frontmatter.private) notes.push(path);
	}
	return notes;
}

/**
 * Successful public passes of the cleanup agent for the user since `since`.
 * Inner join: a run whose chat was purged is not counted (a purged private
 * pass would otherwise pass as public). Failed runs don't count, so a model
 * that is down at boot never uses up the attempts.
 */
function successfulPublicCleanups(db: Db, agentId: string, userId: string, since: number): number {
	const row = db
		.prepare(
			`SELECT COUNT(*) AS n FROM agent_runs r
			 JOIN conversations c ON c.id = r.conversation_id
			 WHERE r.agent_id = ? AND r.user_id = ? AND r.status = 'success'
			   AND c.private = 0 AND r.started_at >= ?`
		)
		.get(agentId, userId, since) as { n: number };
	return row.n;
}

type RequestFn = (db: Db, userId: string, reason: string) => boolean;

async function requestForUser(
	db: Db,
	userId: string,
	agentId: string,
	now: number,
	request: RequestFn
): Promise<void> {
	// The public pass sees nothing of memory under strict privacy: it would
	// "succeed" without folding anything in.
	if (getStrictMemoryPrivacy(db, userId)) return;
	if ((await legacyPreferenceNotes(userId)).length === 0) return;
	const state = getLegacyPreferencesCleanup(db, userId);
	if (state) {
		if (now - state.lastRequestedAt < LEGACY_CLEANUP_REQUEST_GAP_MS) return;
		// Left as they are after that; the settings page lists what remains.
		const attempts = successfulPublicCleanups(db, agentId, userId, state.firstRequestedAt);
		if (attempts >= MAX_LEGACY_CLEANUP_ATTEMPTS) return;
	}
	if (!request(db, userId, 'legacy-preferences-folder')) return;
	setLegacyPreferencesCleanup(db, userId, {
		firstRequestedAt: state?.firstRequestedAt ?? now,
		lastRequestedAt: now
	});
}

/**
 * The daily step: asks the cleanup agent to fold each user's legacy
 * `preferences/` notes into user/preferences.md. Never throws; one user's
 * failure doesn't stop the others.
 */
export async function requestLegacyPreferencesCleanups(
	db: Db,
	now = Date.now(),
	request: RequestFn = requestMemoryCleanup
): Promise<void> {
	try {
		const agentId = builtinAgentId(db, MEMORY_CLEANUP_AGENT);
		if (!agentId) return;
		const users = db.prepare('SELECT id FROM "user"').all() as { id: string }[];
		for (const { id } of users) {
			try {
				await requestForUser(db, id, agentId, now, request);
			} catch (e) {
				log.warn('Failed to check legacy preferences notes', {
					userId: id,
					error: e instanceof Error ? e.message : String(e)
				});
			}
		}
	} catch (e) {
		log.warn('Failed to request legacy preferences cleanups', {
			error: e instanceof Error ? e.message : String(e)
		});
	}
}
