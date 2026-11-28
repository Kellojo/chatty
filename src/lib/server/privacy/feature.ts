/**
 * Whether users can mark chats, memory and agents private: an admin switch in
 * Settings → Private data, off by default. It only shows or hides the private
 * controls; the checks always run, so turning it off never exposes data that
 * is already private.
 *
 * Also the admin's settings for the automatic chat check (privacy/chat-check.ts).
 */
import type { Db } from '../db/index.js';
import { getSetting, setSetting } from '../db/repo/settings.js';

const KEY = 'privateData.enabled';
const DETECT_KEY = 'privateData.detectChats';
const TIMEOUT_KEY = 'privateData.chatCheckTimeoutMs';

/** The chat check's time budget per round of classification calls (ms). */
export const CHAT_CHECK_TIMEOUT = Object.freeze({ default: 8000, min: 2000, max: 60000 });

export function isPrivateDataEnabled(db: Db): boolean {
	return getSetting<unknown>(db, KEY) === true;
}

export function setPrivateDataEnabled(db: Db, enabled: boolean): void {
	setSetting(db, KEY, enabled);
}

/** Whether public chats are checked for private data (on unless an admin turned it off). */
export function isChatDetectionEnabled(db: Db): boolean {
	return getSetting<unknown>(db, DETECT_KEY) !== false;
}

export function setChatDetectionEnabled(db: Db, enabled: boolean): void {
	setSetting(db, DETECT_KEY, enabled);
}

export function chatCheckTimeoutMs(db: Db): number {
	const value = getSetting<unknown>(db, TIMEOUT_KEY);
	if (typeof value !== 'number' || !Number.isFinite(value)) return CHAT_CHECK_TIMEOUT.default;
	return Math.min(CHAT_CHECK_TIMEOUT.max, Math.max(CHAT_CHECK_TIMEOUT.min, Math.round(value)));
}

export function setChatCheckTimeoutMs(db: Db, ms: number): void {
	setSetting(db, TIMEOUT_KEY, ms);
}
