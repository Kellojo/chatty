import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.resetModules();
process.env.DATABASE_PATH = ':memory:';
process.env.APP_SECRET = 'test-secret-test-secret';

const { openDatabase } = await import('../index.js');
const repo = await import('./user-settings.js');

function seedUser(db: ReturnType<typeof openDatabase>, id: string) {
	db.prepare(
		'INSERT INTO "user" (id, name, email, emailVerified, createdAt, updatedAt, role) VALUES (?, ?, ?, 0, 0, 0, \'user\')'
	).run(id, 'A', `${id}@example.com`);
}

describe('user-settings repo', () => {
	let db: ReturnType<typeof openDatabase>;

	beforeEach(() => {
		db = openDatabase(':memory:');
		seedUser(db, 'u1');
	});

	it('returns defaults when nothing is stored', () => {
		expect(repo.getUserSettings(db, 'u1')).toEqual({
			theme: 'system',
			suggestions: repo.getSuggestions(db, 'u1'),
			codingSuggestions: repo.getCodingSuggestions(db, 'u1'),
			globalInstructions: '',
			timeFormat: 'auto',
			sidebarOpen: true,
			favoriteModels: [],
			codingDefaultModel: null,
			notificationTriggers: {
				replies: true,
				needsYou: true,
				codingFinished: true,
				failures: true,
				agentAlerts: true
			},
			pushTriggers: {
				replies: true,
				needsYou: true,
				codingFinished: true,
				failures: true,
				agentAlerts: true
			},
			speechVolume: 1,
			strictMemoryPrivacy: false,
			learnedPreferencesInPrompt: true,
			privateByDefault: false,
			trustedImageHosts: []
		});
		expect(repo.getTheme(db, 'u1')).toBe('system');
		expect(repo.getTimeFormat(db, 'u1')).toBe('auto');
		expect(repo.getSidebarOpen(db, 'u1')).toBe(true);
		expect(repo.getSuggestions(db, 'u1').length).toBeGreaterThan(0);
	});

	it('reads the default coding model, and ignores a malformed one', () => {
		const choice = {
			provider: 'codex',
			providerInstanceId: 'codex',
			model: 'gpt-5.5',
			effort: 'high'
		};
		repo.setUserSetting(db, 'u1', 'codingDefaultModel', choice);
		expect(repo.getUserSettings(db, 'u1').codingDefaultModel).toEqual(choice);
		repo.setUserSetting(db, 'u1', 'codingDefaultModel', { model: 3 });
		expect(repo.getUserSettings(db, 'u1').codingDefaultModel).toBeNull();
	});

	it('reads every stored setting the same as the single-key getters', () => {
		repo.setUserSetting(db, 'u1', 'theme', 'dark');
		repo.setUserSetting(db, 'u1', 'suggestions', ['a', ' ', 3]);
		repo.setUserSetting(db, 'u1', 'codingSuggestions', 'bogus');
		repo.setUserSetting(db, 'u1', 'globalInstructions', '  be brief  ');
		repo.setUserSetting(db, 'u1', 'timeFormat', 'nope');
		repo.setUserSetting(db, 'u1', 'sidebarOpen', false);
		repo.setUserSetting(db, 'u1', 'favoriteModels', ['p/m', 'p/m', 'bad', 1]);
		repo.setUserSetting(db, 'u1', 'notificationTriggers', { replies: false, agentAlerts: false });
		repo.setUserSetting(db, 'u1', 'pushTriggers', { needsYou: false });
		repo.setUserSetting(db, 'u1', 'speechVolume', 0.4);
		repo.setUserSetting(db, 'u1', 'strictMemoryPrivacy', true);
		repo.setUserSetting(db, 'u1', 'privateByDefault', true);
		repo.setUserSetting(db, 'u1', 'learnedPreferencesInPrompt', false);
		seedUser(db, 'u2');
		repo.setUserSetting(db, 'u2', 'theme', 'light');

		const settings = repo.getUserSettings(db, 'u1');
		expect(settings).toEqual({
			theme: repo.getTheme(db, 'u1'),
			suggestions: repo.getSuggestions(db, 'u1'),
			codingSuggestions: repo.getCodingSuggestions(db, 'u1'),
			globalInstructions: repo.getGlobalInstructions(db, 'u1'),
			timeFormat: repo.getTimeFormat(db, 'u1'),
			sidebarOpen: repo.getSidebarOpen(db, 'u1'),
			favoriteModels: repo.getFavoriteModels(db, 'u1'),
			codingDefaultModel: null,
			notificationTriggers: repo.getNotificationTriggers(db, 'u1'),
			pushTriggers: repo.getPushTriggers(db, 'u1'),
			speechVolume: 0.4,
			strictMemoryPrivacy: repo.getStrictMemoryPrivacy(db, 'u1'),
			learnedPreferencesInPrompt: repo.getLearnedPreferencesInPrompt(db, 'u1'),
			privateByDefault: repo.getPrivateByDefault(db, 'u1'),
			trustedImageHosts: repo.getTrustedImageHosts(db, 'u1')
		});
		expect(settings.strictMemoryPrivacy).toBe(true);
		expect(settings.privateByDefault).toBe(true);
		expect(settings.learnedPreferencesInPrompt).toBe(false);
		expect(settings).toMatchObject({
			theme: 'dark',
			suggestions: ['a'],
			globalInstructions: 'be brief',
			timeFormat: 'auto',
			sidebarOpen: false,
			favoriteModels: ['p/m'],
			pushTriggers: { replies: false, needsYou: false, agentAlerts: false }
		});
	});

	it('merges stored notification triggers over the defaults', () => {
		repo.setUserSetting(db, 'u1', 'notificationTriggers', {
			replies: false,
			bogus: 1,
			agentAlerts: 'x'
		});
		expect(repo.getNotificationTriggers(db, 'u1')).toEqual({
			replies: false,
			needsYou: true,
			codingFinished: true,
			failures: true,
			agentAlerts: true
		});
	});

	it('push triggers follow the tab triggers until set themselves', () => {
		repo.setUserSetting(db, 'u1', 'notificationTriggers', { replies: false, agentAlerts: false });
		expect(repo.getPushTriggers(db, 'u1')).toMatchObject({ replies: false, agentAlerts: false });
		repo.setUserSetting(db, 'u1', 'pushTriggers', { replies: true });
		expect(repo.getPushTriggers(db, 'u1')).toMatchObject({ replies: true, agentAlerts: false });
		expect(repo.getNotificationTriggers(db, 'u1').replies).toBe(false);
	});

	it('keeps push triggers put when a tab trigger changes', () => {
		repo.updateNotificationTriggers(db, 'u1', { replies: false });
		expect(repo.getNotificationTriggers(db, 'u1').replies).toBe(false);
		expect(repo.getPushTriggers(db, 'u1').replies).toBe(true);
		repo.updatePushTriggers(db, 'u1', { agentAlerts: false });
		repo.updateNotificationTriggers(db, 'u1', { agentAlerts: true, replies: true });
		expect(repo.getPushTriggers(db, 'u1')).toMatchObject({ replies: true, agentAlerts: false });
	});

	it('falls back to full speech volume for out-of-range stored values', () => {
		for (const bad of [1.5, -0.1, 'loud', null]) {
			repo.setUserSetting(db, 'u1', 'speechVolume', bad);
			expect(repo.getUserSettings(db, 'u1').speechVolume).toBe(1);
		}
		repo.setUserSetting(db, 'u1', 'speechVolume', 0);
		expect(repo.getUserSettings(db, 'u1').speechVolume).toBe(0);
	});

	it('round-trips sidebarOpen per user', () => {
		repo.setUserSetting(db, 'u1', 'sidebarOpen', false);
		expect(repo.getSidebarOpen(db, 'u1')).toBe(false);
		seedUser(db, 'u2');
		expect(repo.getSidebarOpen(db, 'u2')).toBe(true);
	});

	it('falls back to default sidebarOpen for invalid stored data', () => {
		db.prepare('INSERT INTO user_settings (user_id, key, value) VALUES (?, ?, ?)').run(
			'u1',
			'sidebarOpen',
			JSON.stringify('open')
		);
		expect(repo.getSidebarOpen(db, 'u1')).toBe(true);
	});

	it('round-trips favoriteModels and drops invalid or duplicate entries', () => {
		repo.setUserSetting(db, 'u1', 'favoriteModels', ['p1/m1', 'p1/m1', 42, 'nope', 'p2/a/b']);
		expect(repo.getFavoriteModels(db, 'u1')).toEqual(['p1/m1', 'p2/a/b']);
		seedUser(db, 'u2');
		expect(repo.getFavoriteModels(db, 'u2')).toEqual([]);
		repo.setUserSetting(db, 'u1', 'favoriteModels', 'p1/m1');
		expect(repo.getFavoriteModels(db, 'u1')).toEqual([]);
	});

	it('round-trips values per user', () => {
		repo.setUserSetting(db, 'u1', 'theme', 'dark');
		repo.setUserSetting(db, 'u1', 'suggestions', ['one', 'two']);
		expect(repo.getTheme(db, 'u1')).toBe('dark');
		expect(repo.getSuggestions(db, 'u1')).toEqual(['one', 'two']);
		seedUser(db, 'u2');
		expect(repo.getTheme(db, 'u2')).toBe('system');
	});

	it('round-trips global instructions per user', () => {
		repo.setUserSetting(db, 'u1', 'globalInstructions', 'no emojis');
		expect(repo.getGlobalInstructions(db, 'u1')).toBe('no emojis');
		seedUser(db, 'u2');
		expect(repo.getGlobalInstructions(db, 'u2')).toBe('');
	});

	it('round-trips time format per user', () => {
		repo.setUserSetting(db, 'u1', 'timeFormat', '24h');
		expect(repo.getTimeFormat(db, 'u1')).toBe('24h');
		seedUser(db, 'u2');
		expect(repo.getTimeFormat(db, 'u2')).toBe('auto');
	});

	it('clears stored value via deleteUserSetting', () => {
		repo.setUserSetting(db, 'u1', 'globalInstructions', 'answer concisely');
		expect(repo.getGlobalInstructions(db, 'u1')).toBe('answer concisely');
		repo.deleteUserSetting(db, 'u1', 'globalInstructions');
		expect(repo.getGlobalInstructions(db, 'u1')).toBe('');
	});

	it('overwrites existing values', () => {
		repo.setUserSetting(db, 'u1', 'theme', 'dark');
		repo.setUserSetting(db, 'u1', 'theme', 'light');
		expect(repo.getTheme(db, 'u1')).toBe('light');
	});

	it('falls back to defaults for invalid stored data', () => {
		db.prepare('INSERT INTO user_settings (user_id, key, value) VALUES (?, ?, ?)').run(
			'u1',
			'theme',
			JSON.stringify('neon')
		);
		db.prepare('INSERT INTO user_settings (user_id, key, value) VALUES (?, ?, ?)').run(
			'u1',
			'suggestions',
			JSON.stringify('not-an-array')
		);
		db.prepare('INSERT INTO user_settings (user_id, key, value) VALUES (?, ?, ?)').run(
			'u1',
			'globalInstructions',
			JSON.stringify(42)
		);
		db.prepare('INSERT INTO user_settings (user_id, key, value) VALUES (?, ?, ?)').run(
			'u1',
			'timeFormat',
			JSON.stringify('13h')
		);
		expect(repo.getTheme(db, 'u1')).toBe('system');
		expect(repo.getSuggestions(db, 'u1').length).toBeGreaterThan(0);
		expect(repo.getGlobalInstructions(db, 'u1')).toBe('');
		expect(repo.getTimeFormat(db, 'u1')).toBe('auto');
	});

	it('keeps only valid, distinct trusted image hosts, lowercased', () => {
		repo.setUserSetting(db, 'u1', 'trustedImageHosts', [
			'Wow.Zamimg.com',
			'wow.zamimg.com',
			'evil.example/path',
			'user@host.example',
			3
		]);
		expect(repo.getTrustedImageHosts(db, 'u1')).toEqual(['wow.zamimg.com']);
		expect(repo.getUserSettings(db, 'u1').trustedImageHosts).toEqual(['wow.zamimg.com']);
	});

	it('cascades on user delete', () => {
		repo.setUserSetting(db, 'u1', 'theme', 'dark');
		db.prepare('DELETE FROM "user" WHERE id = ?').run('u1');
		expect(repo.getTheme(db, 'u1')).toBe('system');
	});
});

describe('onboarding state', () => {
	let db: ReturnType<typeof openDatabase>;

	beforeEach(() => {
		db = openDatabase(':memory:');
		seedUser(db, 'u1');
	});

	it('is none for accounts that never started it', () => {
		expect(repo.getOnboarding(db, 'u1')).toEqual({ status: 'none', step: null });
	});

	it('records steps while pending', () => {
		repo.startOnboarding(db, 'u1');
		expect(repo.setOnboardingStep(db, 'u1', 'concepts')).toBe(true);
		expect(repo.getOnboarding(db, 'u1')).toEqual({ status: 'pending', step: 'concepts' });
	});

	it('ignores a late step write once finished', () => {
		repo.startOnboarding(db, 'u1');
		repo.finishOnboarding(db, 'u1', 'done');
		expect(repo.setOnboardingStep(db, 'u1', 'model')).toBe(false);
		expect(repo.getOnboarding(db, 'u1')).toEqual({ status: 'done', step: null });
	});

	it('never starts from a step write alone', () => {
		expect(repo.setOnboardingStep(db, 'u1', 'welcome')).toBe(false);
		expect(repo.getOnboarding(db, 'u1').status).toBe('none');
	});
});
