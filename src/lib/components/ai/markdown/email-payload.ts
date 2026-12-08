/**
 * Payload parsing for the email widget: a draft the assistant wrote, or
 * messages passed through from a mail tool (Gmail, IMAP, Outlook…). Tolerant
 * of the shapes mail tools return: addresses as `"Ana <ana@x.pt>"`, bare
 * addresses or `{ name, email }`, dates as ISO or RFC 2822, `snippet` or
 * `text` for the body.
 */

import { parseMoment, type Moment } from './events-payload.js';

export type Address = { name: string | null; email: string | null };

export type EmailItem = {
	key: string;
	subject: string | null;
	from: Address | null;
	to: Address[];
	cc: Address[];
	bcc: Address[];
	date: Moment | null;
	body: string | null;
	unread: boolean;
	starred: boolean;
	attachments: string[];
	/** Written by the assistant, not received: offered to copy and to open in a mail app. */
	draft: boolean;
};

export type EmailList = { title: string | null; emails: EmailItem[]; unread: number };

const MAX_EMAILS = 50;
const MAX_BODY = 20_000;

const rec = (v: unknown): Record<string, unknown> | null =>
	typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
const str = (v: unknown): string | null =>
	typeof v === 'string' && v.trim() ? v.replace(/\s+/g, ' ').trim() : null;

// Deliberately loose: it tells an address from a display name, it doesn't validate one.
const EMAIL_RE = /^[^\s@<>()",;]+@[^\s@<>()",;]+\.[^\s@<>()",;]+$/;

/** `Ana Silva <ana@x.pt>`, `ana@x.pt`, `Ana Silva` or `{ name, email }`. */
function parseAddress(v: unknown): Address | null {
	const o = rec(v);
	if (o) {
		const email = str(o.email) ?? str(o.address) ?? str(o.addr);
		const name = str(o.name) ?? str(o.displayName);
		if (!email && !name) return null;
		return {
			name: name && name !== email ? name : null,
			email: email && EMAIL_RE.test(email) ? email : null
		};
	}
	const s = str(v);
	if (!s) return null;
	const angled = /^(.*?)\s*<([^<>]+)>$/.exec(s);
	if (angled) {
		const name = angled[1].replace(/^"(.*)"$/, '$1').trim() || null;
		const email = EMAIL_RE.test(angled[2].trim()) ? angled[2].trim() : null;
		return name || email ? { name, email } : null;
	}
	return EMAIL_RE.test(s) ? { name: null, email: s } : { name: s, email: null };
}

/** One address, a list of them, or a comma-separated string (commas inside quotes kept). */
function parseAddresses(v: unknown): Address[] {
	const list = Array.isArray(v)
		? v
		: typeof v === 'string'
			? (v.match(/(?:"[^"]*"|<[^>]*>|[^,;])+/g) ?? [])
			: v == null
				? []
				: [v];
	return list.map(parseAddress).filter((a): a is Address => a !== null);
}

/** ISO dates and date-times like the other widgets; anything else `Date` reads (RFC 2822, epoch ms). */
function parseDate(v: unknown, timeZone: string | undefined): Moment | null {
	if (typeof v === 'string') {
		const iso = parseMoment(v, timeZone);
		if (iso) return iso;
	}
	const at = typeof v === 'number' ? v : typeof v === 'string' ? Date.parse(v) : NaN;
	if (!Number.isFinite(at)) return null;
	return parseMoment(new Date(at).toISOString(), timeZone);
}

/** Paragraphs and line breaks kept, trailing spaces and runs of blank lines dropped. */
function bodyOf(v: unknown): string | null {
	if (typeof v !== 'string') return null;
	const text = v
		.replace(/\r\n?/g, '\n')
		.replace(/[ \t]+$/gm, '')
		.replace(/\n{3,}/g, '\n\n')
		.trim();
	return text ? text.slice(0, MAX_BODY) : null;
}

function attachmentsOf(v: unknown): string[] {
	const list = Array.isArray(v) ? v : [];
	return list
		.map((a) => str(a) ?? str(rec(a)?.name) ?? str(rec(a)?.filename))
		.filter((a): a is string => a !== null)
		.slice(0, 12);
}

function isUnread(e: Record<string, unknown>): boolean {
	if (e.unread === true || e.isRead === false || e.read === false || e.seen === false) return true;
	const labels = Array.isArray(e.labels) ? e.labels : Array.isArray(e.labelIds) ? e.labelIds : [];
	return labels.some((l) => typeof l === 'string' && l.toUpperCase() === 'UNREAD');
}

function isStarred(e: Record<string, unknown>): boolean {
	if (e.starred === true || e.flagged === true || e.isFlagged === true) return true;
	const labels = Array.isArray(e.labels) ? e.labels : Array.isArray(e.labelIds) ? e.labelIds : [];
	return labels.some((l) => typeof l === 'string' && l.toUpperCase() === 'STARRED');
}

function parseEmail(v: unknown, i: number, timeZone: string | undefined): EmailItem | null {
	const e = rec(v);
	if (!e) return null;
	const subject = str(e.subject) ?? str(e.title);
	const body = bodyOf(e.body ?? e.text ?? e.content ?? e.snippet ?? e.preview);
	if (!subject && !body) return null;
	return {
		key: str(e.id) ?? str(e.messageId) ?? `email-${i}`,
		subject,
		from: parseAddresses(e.from ?? e.sender)[0] ?? null,
		to: parseAddresses(e.to ?? e.recipients),
		cc: parseAddresses(e.cc),
		bcc: parseAddresses(e.bcc),
		date: parseDate(e.date ?? e.receivedAt ?? e.sentAt ?? e.internalDate, timeZone),
		body,
		unread: isUnread(e),
		starred: isStarred(e),
		attachments: attachmentsOf(e.attachments),
		draft: e.draft === true || /^draft$/i.test(str(e.status) ?? '')
	};
}

export function parseEmails(code: string, viewerTimeZone?: string): EmailList | null {
	let parsed: unknown;
	try {
		parsed = JSON.parse(code);
	} catch {
		return null;
	}
	const root = rec(parsed);
	// A bare message (`{ subject, body }`) is a list of one.
	const list = Array.isArray(parsed)
		? parsed
		: (root?.emails ?? root?.messages ?? root?.items ?? (root?.subject ? [root] : undefined));
	if (!Array.isArray(list)) return null;
	const emails = list
		.slice(0, MAX_EMAILS)
		.map((e, i) => parseEmail(e, i, viewerTimeZone))
		.filter((e): e is EmailItem => e !== null);
	// A list that held entries but none readable is broken, not empty.
	if (list.length > 0 && emails.length === 0) return null;
	return {
		// A bare message's `title` is its subject, not the card's.
		title: list[0] === root ? null : str(root?.title),
		emails,
		unread: emails.filter((e) => e.unread).length
	};
}

/** How a person is shown: their name, else their address. */
export const displayName = (a: Address): string => a.name ?? a.email ?? '';

/** `Ana Silva <ana@x.pt>` for copying, or whichever half there is. */
export const fullAddress = (a: Address): string =>
	a.name && a.email ? `${a.name} <${a.email}>` : displayName(a);

/**
 * A `mailto:` link that opens the draft in the viewer's mail app, or null when
 * there's no address to send it to and nothing to say. Only the addresses are
 * put before the `?`, so a display name can't smuggle in headers.
 */
export function mailtoHref(e: EmailItem): string | null {
	const addrs = (list: Address[]) =>
		list
			.map((a) => a.email)
			.filter((a): a is string => a !== null)
			.map(encodeURIComponent)
			.join(',');
	const params = [
		['cc', addrs(e.cc)],
		['bcc', addrs(e.bcc)],
		['subject', e.subject ? encodeURIComponent(e.subject) : ''],
		// Mail apps expect CRLF line breaks in a mailto body.
		['body', e.body ? encodeURIComponent(e.body.replace(/\n/g, '\r\n')) : '']
	].filter(([, value]) => value);
	const to = addrs(e.to);
	if (!to && params.length === 0) return null;
	return `mailto:${to}${params.length ? '?' + params.map(([k, v]) => `${k}=${v}`).join('&') : ''}`;
}

/** A `mailto:` reply to a received message: to its sender, `Re:` subject; null without a sender address. */
export function replyHref(e: EmailItem): string | null {
	if (!e.from?.email) return null;
	const subject = e.subject ? (/^re:/i.test(e.subject) ? e.subject : `Re: ${e.subject}`) : null;
	return mailtoHref({ ...e, to: [e.from], cc: [], bcc: [], subject, body: null });
}

/** The draft as plain text: headers that are set, a blank line, the body. */
export function emailText(e: EmailItem): string {
	const line = (label: string, list: Address[]) =>
		list.length ? `${label}: ${list.map(fullAddress).join(', ')}` : null;
	const head = [
		line('To', e.to),
		line('Cc', e.cc),
		line('Bcc', e.bcc),
		e.subject ? `Subject: ${e.subject}` : null
	].filter(Boolean);
	return [head.join('\n'), e.body ?? ''].filter(Boolean).join('\n\n');
}
