import { decodeModelRef, isMappingProviderId, mappingIdFromProviderId } from './model-ref.js';
import type {
	ModelMapping,
	PrivacyCheckKind,
	PrivacyCheckState,
	PrivateDataStatus,
	UnreadAttachment
} from './types.js';

/** What the app shell knows when the private-data feature is off (or not loaded). */
export const PRIVATE_DATA_OFF: PrivateDataStatus = {
	enabled: false,
	available: false,
	sttTrusted: false,
	ttsTrusted: false
};

/** A provider as the pickers see it; `allowPrivate` marks one trusted with private data. */
type TrustProvider = { id: string; allowPrivate?: boolean };

/** The providers trusted with private data, among the pickers' groups. */
export function trustedProviderIds(groups: readonly { provider: TrustProvider }[]): Set<string> {
	return new Set(groups.filter((g) => g.provider.allowPrivate === true).map((g) => g.provider.id));
}

/** A mapping may run a private chat only when every target is on a trusted provider. */
export function mappingTrusted(
	mapping: Pick<ModelMapping, 'targets'>,
	trusted: ReadonlySet<string>
): boolean {
	return mapping.targets.length > 0 && mapping.targets.every((t) => trusted.has(t.providerId));
}

/**
 * Whether a picker value (`providerId/modelId`, or a mapping's ref) may run a
 * private chat. Unknown providers and mappings count as untrusted.
 */
export function modelValueTrusted(
	value: string,
	trusted: ReadonlySet<string>,
	mappings: readonly ModelMapping[]
): boolean {
	if (!value) return false;
	const { providerId } = decodeModelRef(value);
	if (isMappingProviderId(providerId)) {
		const id = mappingIdFromProviderId(providerId);
		const mapping = mappings.find((m) => m.id === id);
		return mapping ? mappingTrusted(mapping, trusted) : false;
	}
	return trusted.has(providerId);
}

/** The one-line reminder under the composer of a private chat (new and existing). */
export const PRIVATE_CHAT_HINT = 'Private chat: only models trusted with private data see it.';

/**
 * A part the server writes into a reply at the moment the chat became private,
 * so the chat shows where it happened: a tool handed the turn private data, or
 * the automatic check found private data in the message or the reply.
 * Data parts never reach the model.
 */
export const PRIVACY_NOTICE_PART = 'data-privacy-notice';

/** What made the chat private: the user's message or the reply looked private (automatic check). */
export type PrivacyNoticeSource = 'message' | 'reply';

export interface PrivacyNotice {
	/** What the turn read, as a short noun phrase: "a private note", "a private chat". */
	reason: string;
	/** Set for the automatic check: which text looked private. Absent: a tool read private data. */
	source?: PrivacyNoticeSource;
	/** What it looked like, for the automatic check: "health", "contact details". */
	labels?: string[];
}

/** The notice part for a chat the automatic check made private. */
export function autoPrivacyNoticePart(
	source: PrivacyNoticeSource,
	labels: string[],
	reason: string
) {
	return { type: PRIVACY_NOTICE_PART, data: { reason, source, labels } } as const;
}

export function readPrivacyNotice(part: { type: string }): PrivacyNotice | null {
	if (part.type !== PRIVACY_NOTICE_PART) return null;
	const data = (part as { data?: { reason?: unknown; source?: unknown; labels?: unknown } }).data;
	const reason =
		typeof data?.reason === 'string' && data.reason.trim() ? data.reason.trim() : 'private data';
	const source = data?.source === 'message' || data?.source === 'reply' ? data.source : undefined;
	const labels = Array.isArray(data?.labels)
		? data.labels.filter((l): l is string => typeof l === 'string' && l.trim() !== '')
		: undefined;
	return source ? { reason, source, labels } : { reason };
}

/** True when every part is a privacy notice: a refused turn's reply holds nothing else. */
export function onlyPrivacyNotices(parts: readonly { type: string }[]): boolean {
	return parts.length > 0 && parts.every((p) => p.type === PRIVACY_NOTICE_PART);
}

/** What the chat knows about one message's automatic privacy check (from its events). */
export interface PrivacyCheck {
	kind: PrivacyCheckKind;
	state: PrivacyCheckState;
	labels?: string[];
	/** For `private`: this check made the chat private. */
	promoted?: boolean;
	unread?: UnreadAttachment[];
	/** `paused` again within the same pause: said once already. */
	repeat?: boolean;
}

const UNREAD_NAMES: Record<UnreadAttachment, string> = {
	images: 'images',
	audio: 'audio',
	pdfs: 'PDFs',
	files: 'other files'
};

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** "images and PDFs" */
function listUnread(unread: readonly UnreadAttachment[]): string {
	const names = unread.map((u) => UNREAD_NAMES[u]);
	return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0];
}

/** The quiet mark beside a message's time: its check running, or done with nothing found. */
export interface PrivacyCheckMarkCopy {
	state: 'checking' | 'clear';
	/** What the mark says (its accessible name and the tooltip's first line). */
	label: string;
	/** Shown beside the icon, when the mark says it out loud (a reply's check: no thinking line does). */
	inline: string | null;
	/** The tooltip's second line. */
	detail: string;
}

/**
 * How a check shows in the chat. `mark`: the quiet mark beside the message's
 * time while the check runs or once it's clear (no extra line on a normal
 * turn). `row`: a line under the message when it needs a look (`warn`), or
 * when a hit left the chat public (`quiet`).
 */
export function privacyCheckCopy(check: PrivacyCheck): {
	row: { text: string; tone: 'warn' | 'quiet' } | null;
	mark: PrivacyCheckMarkCopy | null;
} {
	const subject = check.kind === 'message' ? 'your message' : 'this reply';
	const labels = check.labels && check.labels.length > 0 ? ` (${check.labels.join(', ')})` : '';
	const checking = (inline: string | null): PrivacyCheckMarkCopy => ({
		state: 'checking',
		label: `Checking ${subject} for private data`,
		inline,
		detail:
			check.kind === 'message'
				? 'Your trusted Decisions model reads it before any other model. Private data makes this chat private.'
				: 'Your trusted Decisions model reads it. Private data makes this chat private.'
	});
	switch (check.state) {
		case 'checking':
			// A message's check holds up the turn: the thinking line says it in words.
			return {
				row: null,
				mark: checking(check.kind === 'message' ? null : 'Checking for private data…')
			};
		case 'late':
			// Either way the check keeps going: its mark stays until the answer comes.
			return check.kind === 'message'
				? {
						row: {
							text: 'The check is slow, so your message was sent unchecked. Still checking',
							tone: 'warn'
						},
						mark: checking(null)
					}
				: { row: null, mark: checking('Still checking for private data…') };
		case 'failed':
			return {
				row: { text: `Couldn't check ${subject} for private data`, tone: 'warn' },
				mark: null
			};
		case 'paused':
			return {
				row: check.repeat
					? null
					: {
							text: `Privacy checks are paused, so ${subject} wasn't checked`,
							tone: 'warn'
						},
				mark: null
			};
		case 'private':
			// A chat it made private shows the privacy notice instead.
			return {
				row: check.promoted
					? null
					: {
							text: `Looked like private data${labels}; the chat stays public, as you chose`,
							tone: 'quiet'
						},
				mark: null
			};
		case 'clear': {
			const unread = check.unread && check.unread.length > 0;
			const skipped = unread ? `${capitalize(listUnread(check.unread!))} aren't checked. ` : '';
			return {
				row: null,
				mark: {
					state: 'clear',
					label: unread ? 'No private data found in the text' : 'No private data found',
					inline: null,
					detail: `${skipped}Read by your trusted Decisions model.`
				}
			};
		}
	}
}
