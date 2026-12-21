import type { Db } from '../index.js';
import type { CodingModelChoice } from '$lib/coding-environments.js';
import {
	DEFAULT_USER_SETTINGS,
	NOTIFICATION_TRIGGER_KEYS,
	MAX_TRUSTED_IMAGE_HOSTS,
	THEMES,
	TIME_FORMATS,
	normalizeImageHost,
	type NotificationTriggers,
	type Theme,
	type TimeFormat,
	type UserSettings
} from '$lib/user-settings.js';
import {
	parseOnboardingState,
	type OnboardingState,
	type OnboardingStep
} from '$lib/onboarding.js';

interface UserSettingRow {
	key: string;
	value: string;
}

export function getUserSetting<T>(db: Db, userId: string, key: string): T | undefined {
	const row = db
		.prepare('SELECT value FROM user_settings WHERE user_id = ? AND key = ?')
		.get(userId, key) as Pick<UserSettingRow, 'value'> | undefined;
	if (!row) return undefined;
	return JSON.parse(row.value) as T;
}

export function setUserSetting(db: Db, userId: string, key: string, value: unknown): void {
	db.prepare(
		`INSERT INTO user_settings (user_id, key, value) VALUES (?, ?, ?)
		 ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value`
	).run(userId, key, JSON.stringify(value));
}

export function deleteUserSetting(db: Db, userId: string, key: string): void {
	db.prepare('DELETE FROM user_settings WHERE user_id = ? AND key = ?').run(userId, key);
}

// Each setting's stored value (undefined when unset), validated, with its default.

function parseTheme(value: unknown): Theme {
	return THEMES.includes(value as Theme) ? (value as Theme) : DEFAULT_USER_SETTINGS.theme;
}

function parseSuggestionList(value: unknown, key: 'suggestions' | 'codingSuggestions'): string[] {
	if (!Array.isArray(value)) return DEFAULT_USER_SETTINGS[key];
	return value.filter((s): s is string => typeof s === 'string' && s.trim().length > 0);
}

function parseGlobalInstructions(value: unknown): string {
	if (typeof value !== 'string') return DEFAULT_USER_SETTINGS.globalInstructions;
	return value.trim();
}

function parseTimeFormat(value: unknown): TimeFormat {
	return TIME_FORMATS.includes(value as TimeFormat)
		? (value as TimeFormat)
		: DEFAULT_USER_SETTINGS.timeFormat;
}

function parseSidebarOpen(value: unknown): boolean {
	return typeof value === 'boolean' ? value : DEFAULT_USER_SETTINGS.sidebarOpen;
}

function parseFavoriteModels(value: unknown): string[] {
	if (!Array.isArray(value)) return DEFAULT_USER_SETTINGS.favoriteModels;
	return [...new Set(value.filter((v): v is string => typeof v === 'string' && v.includes('/')))];
}

function parseCodingDefaultModel(value: unknown): CodingModelChoice | null {
	if (!value || typeof value !== 'object') return DEFAULT_USER_SETTINGS.codingDefaultModel;
	const { provider, providerInstanceId, model, effort } = value as Record<string, unknown>;
	if (typeof providerInstanceId !== 'string' || typeof model !== 'string') {
		return DEFAULT_USER_SETTINGS.codingDefaultModel;
	}
	return {
		provider: typeof provider === 'string' ? provider : '',
		providerInstanceId,
		model,
		effort: typeof effort === 'string' ? effort : null
	};
}

function parseSpeechVolume(value: unknown): number {
	return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1
		? value
		: DEFAULT_USER_SETTINGS.speechVolume;
}

function parseStrictMemoryPrivacy(value: unknown): boolean {
	return typeof value === 'boolean' ? value : DEFAULT_USER_SETTINGS.strictMemoryPrivacy;
}

function parseLearnedPreferencesInPrompt(value: unknown): boolean {
	return typeof value === 'boolean' ? value : DEFAULT_USER_SETTINGS.learnedPreferencesInPrompt;
}

function parsePrivateByDefault(value: unknown): boolean {
	return typeof value === 'boolean' ? value : DEFAULT_USER_SETTINGS.privateByDefault;
}

function parseTrustedImageHosts(value: unknown): string[] {
	if (!Array.isArray(value)) return DEFAULT_USER_SETTINGS.trustedImageHosts;
	const hosts = value.map(normalizeImageHost).filter((h): h is string => h !== null);
	return [...new Set(hosts)].slice(0, MAX_TRUSTED_IMAGE_HOSTS);
}

/** Stored trigger flags merged over `base`, so new trigger keys default sensibly. */
function readTriggers(value: unknown, base: NotificationTriggers): NotificationTriggers {
	const triggers = { ...base };
	if (value && typeof value === 'object') {
		for (const key of NOTIFICATION_TRIGGER_KEYS) {
			const v = (value as Record<string, unknown>)[key];
			if (typeof v === 'boolean') triggers[key] = v;
		}
	}
	return triggers;
}

export function getTheme(db: Db, userId: string): Theme {
	return parseTheme(getUserSetting<unknown>(db, userId, 'theme'));
}

export function getSuggestions(db: Db, userId: string): string[] {
	return parseSuggestionList(getUserSetting<unknown>(db, userId, 'suggestions'), 'suggestions');
}

export function getCodingSuggestions(db: Db, userId: string): string[] {
	return parseSuggestionList(
		getUserSetting<unknown>(db, userId, 'codingSuggestions'),
		'codingSuggestions'
	);
}

export function getGlobalInstructions(db: Db, userId: string): string {
	return parseGlobalInstructions(getUserSetting<unknown>(db, userId, 'globalInstructions'));
}

export function getTimeFormat(db: Db, userId: string): TimeFormat {
	return parseTimeFormat(getUserSetting<unknown>(db, userId, 'timeFormat'));
}

export function getSidebarOpen(db: Db, userId: string): boolean {
	return parseSidebarOpen(getUserSetting<unknown>(db, userId, 'sidebarOpen'));
}

export function getFavoriteModels(db: Db, userId: string): string[] {
	return parseFavoriteModels(getUserSetting<unknown>(db, userId, 'favoriteModels'));
}

/**
 * Strict memory privacy (Q5): turns that may not see private data get nothing
 * from memory or past chats, not even a count of what was hidden.
 */
export function getStrictMemoryPrivacy(db: Db, userId: string): boolean {
	return parseStrictMemoryPrivacy(getUserSetting<unknown>(db, userId, 'strictMemoryPrivacy'));
}

/** Chats get the learned preferences note in their system prompt. */
export function getLearnedPreferencesInPrompt(db: Db, userId: string): boolean {
	return parseLearnedPreferencesInPrompt(
		getUserSetting<unknown>(db, userId, 'learnedPreferencesInPrompt')
	);
}

/** New chats start private (the caller checks that private data is on and available). */
export function getPrivateByDefault(db: Db, userId: string): boolean {
	return parsePrivateByDefault(getUserSetting<unknown>(db, userId, 'privateByDefault'));
}

/** Hosts whose images in replies load without a click (see `/api/image`). */
export function getTrustedImageHosts(db: Db, userId: string): string[] {
	return parseTrustedImageHosts(getUserSetting<unknown>(db, userId, 'trustedImageHosts'));
}

/** What an open tab alerts about. */
export function getNotificationTriggers(db: Db, userId: string): NotificationTriggers {
	return readTriggers(
		getUserSetting<unknown>(db, userId, 'notificationTriggers'),
		DEFAULT_USER_SETTINGS.notificationTriggers
	);
}

/** What is pushed. Keys never set follow the tab's choice, which predates per-channel triggers. */
export function getPushTriggers(db: Db, userId: string): NotificationTriggers {
	return readTriggers(
		getUserSetting<unknown>(db, userId, 'pushTriggers'),
		getNotificationTriggers(db, userId)
	);
}

/** Changes some tab triggers. Push triggers that still follow them are pinned first. */
export function updateNotificationTriggers(
	db: Db,
	userId: string,
	patch: Partial<NotificationTriggers>
): void {
	db.transaction(() => {
		if (getUserSetting(db, userId, 'pushTriggers') === undefined) {
			setUserSetting(db, userId, 'pushTriggers', getPushTriggers(db, userId));
		}
		setUserSetting(db, userId, 'notificationTriggers', {
			...getNotificationTriggers(db, userId),
			...patch
		});
	})();
}

/** Changes some push triggers. */
export function updatePushTriggers(
	db: Db,
	userId: string,
	patch: Partial<NotificationTriggers>
): void {
	setUserSetting(db, userId, 'pushTriggers', { ...getPushTriggers(db, userId), ...patch });
}

/** All of the user's settings, read in one query. */
export function getUserSettings(db: Db, userId: string): UserSettings {
	const rows = db
		.prepare('SELECT key, value FROM user_settings WHERE user_id = ?')
		.all(userId) as UserSettingRow[];
	const stored = new Map(rows.map((row) => [row.key, JSON.parse(row.value) as unknown]));
	const notificationTriggers = readTriggers(
		stored.get('notificationTriggers'),
		DEFAULT_USER_SETTINGS.notificationTriggers
	);
	return {
		theme: parseTheme(stored.get('theme')),
		suggestions: parseSuggestionList(stored.get('suggestions'), 'suggestions'),
		codingSuggestions: parseSuggestionList(stored.get('codingSuggestions'), 'codingSuggestions'),
		globalInstructions: parseGlobalInstructions(stored.get('globalInstructions')),
		timeFormat: parseTimeFormat(stored.get('timeFormat')),
		sidebarOpen: parseSidebarOpen(stored.get('sidebarOpen')),
		favoriteModels: parseFavoriteModels(stored.get('favoriteModels')),
		codingDefaultModel: parseCodingDefaultModel(stored.get('codingDefaultModel')),
		notificationTriggers,
		pushTriggers: readTriggers(stored.get('pushTriggers'), notificationTriggers),
		speechVolume: parseSpeechVolume(stored.get('speechVolume')),
		strictMemoryPrivacy: parseStrictMemoryPrivacy(stored.get('strictMemoryPrivacy')),
		learnedPreferencesInPrompt: parseLearnedPreferencesInPrompt(
			stored.get('learnedPreferencesInPrompt')
		),
		privateByDefault: parsePrivateByDefault(stored.get('privateByDefault')),
		trustedImageHosts: parseTrustedImageHosts(stored.get('trustedImageHosts'))
	};
}

// ── Legacy preferences cleanup ─────────────────────────────────────────────
// Server-only bookkeeping for folding the older `preferences/` memory folder
// into user/preferences.md (memory/legacyPreferences.ts). Kept out of
// `UserSettings` and the generic settings PUT.

const LEGACY_PREFERENCES_KEY = 'legacyPreferencesCleanup';

export interface LegacyPreferencesCleanupState {
	/** When the first cleanup was requested; successful runs from then on count as attempts. */
	firstRequestedAt: number;
	lastRequestedAt: number;
}

export function getLegacyPreferencesCleanup(
	db: Db,
	userId: string
): LegacyPreferencesCleanupState | null {
	const value = getUserSetting<unknown>(db, userId, LEGACY_PREFERENCES_KEY);
	if (!value || typeof value !== 'object') return null;
	const { firstRequestedAt, lastRequestedAt } = value as Record<string, unknown>;
	if (typeof firstRequestedAt !== 'number' || typeof lastRequestedAt !== 'number') return null;
	return { firstRequestedAt, lastRequestedAt };
}

export function setLegacyPreferencesCleanup(
	db: Db,
	userId: string,
	state: LegacyPreferencesCleanupState
): void {
	setUserSetting(db, userId, LEGACY_PREFERENCES_KEY, state);
}

// ── Onboarding ──────────────────────────────────────────────────────────────
// Kept out of `UserSettings` (and the generic settings PUT): it has its own
// endpoint whose writes are ordered so a late step can't reopen a finished flow.

const ONBOARDING_KEY = 'onboarding';

export function getOnboarding(db: Db, userId: string): OnboardingState {
	return parseOnboardingState(getUserSetting<unknown>(db, userId, ONBOARDING_KEY));
}

/** Marks a brand-new account to be shown the welcome flow on its next visit. */
export function startOnboarding(db: Db, userId: string): void {
	setUserSetting(db, userId, ONBOARDING_KEY, { status: 'pending', step: null });
}

/** Remembers the step reached. A no-op unless onboarding is still pending. */
export function setOnboardingStep(db: Db, userId: string, step: OnboardingStep): boolean {
	return (
		db
			.prepare(
				`UPDATE user_settings SET value = json_set(value, '$.step', ?)
				 WHERE user_id = ? AND key = ? AND json_extract(value, '$.status') = 'pending'`
			)
			.run(step, userId, ONBOARDING_KEY).changes > 0
	);
}

export function finishOnboarding(db: Db, userId: string, status: 'done' | 'skipped'): void {
	setUserSetting(db, userId, ONBOARDING_KEY, { status, step: null });
}
