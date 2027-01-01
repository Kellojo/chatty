import type { CodingModelChoice } from './coding-environments.js';

export const THEMES = ['light', 'dark', 'system'] as const;

export type Theme = (typeof THEMES)[number];

export const TIME_FORMATS = ['auto', '12h', '24h'] as const;

export type TimeFormat = (typeof TIME_FORMATS)[number];

export const DEFAULT_SUGGESTIONS = [
	'Explain a concept I keep forgetting',
	'Draft an email to my team',
	'Help me plan my week',
	'Brainstorm names for a project'
];

/** Quick starts for coding tasks; they fill the prompt rather than send it. */
export const DEFAULT_CODING_SUGGESTIONS = [
	'Explain the codebase',
	'Fix failing tests',
	'Find and fix a bug'
];

export const MAX_SUGGESTIONS = 8;

export const MAX_GLOBAL_INSTRUCTIONS_LENGTH = 2000;

/** Cap on starred models (encoded `providerId/modelId` refs). */
export const MAX_FAVORITE_MODELS = 50;

/** Cap on image hosts the user trusts to load without a click. */
export const MAX_TRUSTED_IMAGE_HOSTS = 100;

/**
 * `v` as a lowercase hostname (no port, path or credentials), or null when it
 * isn't one. Trusted image hosts are stored and matched in this form.
 */
export function normalizeImageHost(v: unknown): string | null {
	if (typeof v !== 'string') return null;
	const s = v.trim().toLowerCase();
	if (!s || s.length > 253 || !URL.canParse(`https://${s}/`)) return null;
	return new URL(`https://${s}/`).hostname === s ? s : null;
}

/**
 * Which events may alert the user. Kept per channel: `notificationTriggers` for
 * an open tab (title flash, pop-up, sound), `pushTriggers` for Web Push.
 */
export interface NotificationTriggers {
	/** A chat reply finished while you weren't looking at it. */
	replies: boolean;
	/** A coding task is waiting for your approval or answer. */
	needsYou: boolean;
	/** A coding task finished its run. */
	codingFinished: boolean;
	/** A coding task or agent run failed. */
	failures: boolean;
	/** An agent run finished that its agent's alert setting lets through. */
	agentAlerts: boolean;
}

export const NOTIFICATION_TRIGGER_KEYS = [
	'replies',
	'needsYou',
	'codingFinished',
	'failures',
	'agentAlerts'
] as const satisfies readonly (keyof NotificationTriggers)[];

export const DEFAULT_NOTIFICATION_TRIGGERS: NotificationTriggers = {
	replies: true,
	needsYou: true,
	codingFinished: true,
	failures: true,
	agentAlerts: true
};

export interface UserSettings {
	theme: Theme;
	suggestions: string[];
	codingSuggestions: string[];
	globalInstructions: string;
	timeFormat: TimeFormat;
	sidebarOpen: boolean;
	/** Starred models as encoded refs (`providerId/modelId`), in starring order. */
	favoriteModels: string[];
	/** Model and effort new coding tasks start with; null follows each environment's own default. */
	codingDefaultModel: CodingModelChoice | null;
	/** Alerts an open Chatty tab raises. */
	notificationTriggers: NotificationTriggers;
	/** Pushes the server sends while Chatty is closed; until set, these follow `notificationTriggers`. */
	pushTriggers: NotificationTriggers;
	/** Read-aloud volume, from 0 (muted) to 1 (full). */
	speechVolume: number;
	/**
	 * Strict memory privacy: models that may not see private data get nothing
	 * from memory or past chats, not even a count of hidden items.
	 */
	strictMemoryPrivacy: boolean;
	/**
	 * Chats get the learned preferences note from memory (user/preferences.md)
	 * in their system prompt, when memory is on for them.
	 */
	learnedPreferencesInPrompt: boolean;
	/**
	 * New chats start private (only while private data is on and a provider
	 * is trusted with it). Coding tasks are never private.
	 */
	privateByDefault: boolean;
	/**
	 * Hosts whose remote images in replies load without a click (through the
	 * image proxy), added from an image's click-to-load placeholder.
	 */
	trustedImageHosts: string[];
}

export const DEFAULT_USER_SETTINGS: UserSettings = {
	theme: 'system',
	suggestions: DEFAULT_SUGGESTIONS,
	codingSuggestions: DEFAULT_CODING_SUGGESTIONS,
	globalInstructions: '',
	timeFormat: 'auto',
	sidebarOpen: true,
	favoriteModels: [],
	codingDefaultModel: null,
	notificationTriggers: DEFAULT_NOTIFICATION_TRIGGERS,
	pushTriggers: DEFAULT_NOTIFICATION_TRIGGERS,
	speechVolume: 1,
	strictMemoryPrivacy: false,
	learnedPreferencesInPrompt: true,
	privateByDefault: false,
	trustedImageHosts: []
};
