import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.resetModules();
process.env.DATABASE_PATH = ':memory:';
process.env.APP_SECRET = 'test-secret-test-secret';
process.env.MEMORY_VOLUME = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-chat-legacy-prefs-'));

const { getDb, closeDb } = await import('../db/index.js');
const { writeConcept } = await import('./bundle.js');
const { bundleDir } = await import('./paths.js');
const { createAgent } = await import('../db/repo/agents.js');
const { createAgentRun, finishAgentRun } = await import('../db/repo/agent-runs.js');
const { createConversation } = await import('../db/repo/conversations.js');
const { getLegacyPreferencesCleanup, getUserSettings, setUserSetting } =
	await import('../db/repo/user-settings.js');
const legacy = await import('./legacyPreferences.js');

type Db = ReturnType<typeof getDb>;
let db: Db;
let cleanupId: string;
const HOUR = 60 * 60 * 1000;

beforeEach(async () => {
	closeDb();
	db = getDb();
	db.prepare(
		`INSERT INTO "user" (id, email, name, "emailVerified", "createdAt", "updatedAt", role) VALUES
		 ('u1', 'a@b.c', 'A', 0, 0, 0, 'user'),
		 ('u2', 'd@e.f', 'D', 0, 0, 0, 'user')`
	).run();
	cleanupId = createAgent(db, null, {
		name: 'memory-cleanup',
		systemPrompt: 'x',
		triggerType: 'event',
		triggerConfig: { event: 'memory.changed', every: 5 }
	}).id;
	for (const user of ['u1', 'u2']) {
		await fs.promises.rm(bundleDir('user', user), { recursive: true, force: true });
	}
});

async function writeNote(userId: string, relPath: string, isPrivate = false) {
	await writeConcept(
		db,
		'user',
		userId,
		relPath,
		{ frontmatter: { title: relPath, private: isPrivate }, body: '- Metric units.' },
		{ author: `user:${userId}`, userId }
	);
}

/** A finished run of the cleanup agent: its public pass, or its private one. */
function cleanupRun(userId: string, status: 'success' | 'failed', isPrivate = false) {
	const conversation = createConversation(db, userId, { title: 'run' });
	if (isPrivate)
		db.prepare('UPDATE conversations SET private = 1 WHERE id = ?').run(conversation.id);
	const run = createAgentRun(db, {
		agentId: cleanupId,
		userId,
		trigger: 'event',
		conversationId: conversation.id
	});
	finishAgentRun(db, run.id, status);
	return conversation.id;
}

describe('requestLegacyPreferencesCleanups', () => {
	it('asks only for users with public notes under preferences/', async () => {
		await writeNote('u1', 'preferences/units.md');
		await writeNote('u2', 'user/preferences.md');
		const request = vi.fn().mockReturnValue(true);
		await legacy.requestLegacyPreferencesCleanups(db, Date.now(), request);
		expect(request).toHaveBeenCalledTimes(1);
		expect(request).toHaveBeenCalledWith(db, 'u1', expect.any(String));
		expect(getLegacyPreferencesCleanup(db, 'u2')).toBeNull();
	});

	it('ignores a folder of private notes', async () => {
		await writeNote('u1', 'preferences/health.md', true);
		const request = vi.fn().mockReturnValue(true);
		await legacy.requestLegacyPreferencesCleanups(db, Date.now(), request);
		expect(request).not.toHaveBeenCalled();
	});

	it('skips users with strict memory privacy, whose public pass sees nothing', async () => {
		await writeNote('u1', 'preferences/units.md');
		setUserSetting(db, 'u1', 'strictMemoryPrivacy', true);
		const request = vi.fn().mockReturnValue(true);
		await legacy.requestLegacyPreferencesCleanups(db, Date.now(), request);
		expect(request).not.toHaveBeenCalled();
	});

	it('asks again only after the gap, and failed runs spend no attempt', async () => {
		await writeNote('u1', 'preferences/units.md');
		const request = vi.fn().mockReturnValue(true);
		const start = Date.now() - 10 * 24 * HOUR;
		await legacy.requestLegacyPreferencesCleanups(db, start, request);
		await legacy.requestLegacyPreferencesCleanups(db, start + 2 * HOUR, request);
		expect(request).toHaveBeenCalledTimes(1);

		cleanupRun('u1', 'failed');
		cleanupRun('u1', 'failed');
		cleanupRun('u1', 'failed');
		await legacy.requestLegacyPreferencesCleanups(db, start + 21 * HOUR, request);
		expect(request).toHaveBeenCalledTimes(2);
		expect(getLegacyPreferencesCleanup(db, 'u1')).toEqual({
			firstRequestedAt: start,
			lastRequestedAt: start + 21 * HOUR
		});
	});

	it('stops after three successful public passes; a private pass or purged chat counts for nothing', async () => {
		await writeNote('u1', 'preferences/units.md');
		const request = vi.fn().mockReturnValue(true);
		const start = Date.now() - 10 * 24 * HOUR;
		await legacy.requestLegacyPreferencesCleanups(db, start, request);

		cleanupRun('u1', 'success');
		cleanupRun('u1', 'success', true);
		const purged = cleanupRun('u1', 'success', true);
		db.prepare('UPDATE agent_runs SET conversation_id = NULL WHERE conversation_id = ?').run(
			purged
		);
		db.prepare('DELETE FROM conversations WHERE id = ?').run(purged);
		cleanupRun('u1', 'success');
		await legacy.requestLegacyPreferencesCleanups(db, start + 21 * HOUR, request);
		expect(request).toHaveBeenCalledTimes(2);

		cleanupRun('u1', 'success');
		await legacy.requestLegacyPreferencesCleanups(db, start + 42 * HOUR, request);
		expect(request).toHaveBeenCalledTimes(2);
	});

	it('does nothing once the folder is gone', async () => {
		await writeNote('u1', 'preferences/units.md');
		const request = vi.fn().mockReturnValue(true);
		const start = Date.now() - 10 * 24 * HOUR;
		await legacy.requestLegacyPreferencesCleanups(db, start, request);
		await fs.promises.rm(path.join(bundleDir('user', 'u1'), 'preferences'), {
			recursive: true
		});
		await legacy.requestLegacyPreferencesCleanups(db, start + 21 * HOUR, request);
		expect(request).toHaveBeenCalledTimes(1);
	});

	it('writes no state when the request was refused (agent disabled)', async () => {
		await writeNote('u1', 'preferences/units.md');
		const request = vi.fn().mockReturnValue(false);
		await legacy.requestLegacyPreferencesCleanups(db, Date.now(), request);
		expect(request).toHaveBeenCalledTimes(1);
		expect(getLegacyPreferencesCleanup(db, 'u1')).toBeNull();
	});

	it("keeps going for other users when one user's check throws", async () => {
		await writeNote('u1', 'preferences/units.md');
		await writeNote('u2', 'preferences/units.md');
		const request = vi.fn((_db: Db, userId: string) => {
			if (userId === 'u1') throw new Error('boom');
			return true;
		});
		await expect(
			legacy.requestLegacyPreferencesCleanups(db, Date.now(), request)
		).resolves.toBeUndefined();
		expect(request).toHaveBeenCalledWith(db, 'u2', expect.any(String));
	});

	it("keeps its bookkeeping out of the user's settings", async () => {
		await writeNote('u1', 'preferences/units.md');
		await legacy.requestLegacyPreferencesCleanups(db, Date.now(), () => true);
		expect(getLegacyPreferencesCleanup(db, 'u1')).not.toBeNull();
		expect(Object.keys(getUserSettings(db, 'u1'))).not.toContain('legacyPreferencesCleanup');
	});
});
