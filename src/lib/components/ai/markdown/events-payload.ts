/**
 * Payload parsing for the ```events widget: concerts, festivals, games,
 * shows, calendar entries… anything with a date. Times are kept as the wall-clock time at the
 * venue: `2026-11-14T20:00` stays 20:00, while an instant with an offset
 * (`…Z`, `…+01:00`) is shown in the payload's `timeZone` (or the viewer's).
 */

import { inlineImageUrl, normalizeImageUrl } from './image-url.js';
import { addDays, isoDay } from './mealplan-payload.js';

export type EventStatus = 'soldout' | 'few' | 'cancelled' | 'postponed' | 'free';

export type Moment = { date: string; time: string | null };

export type EventItem = {
	key: string;
	title: string;
	start: Moment;
	end: Moment | null;
	venue: string | null;
	city: string | null;
	lineup: string[];
	category: string | null;
	/**
	 * An inline `data:image/` URI, or a remote http(s) URL as the payload wrote it.
	 * The widget shows a remote one only when the reply's own tool results returned it
	 * (see `autoImageUrl`), so a made-up URL can't leak chat data.
	 */
	image: string | null;
	url: string | null;
	price: string | null;
	status: EventStatus | null;
	doors: string | null;
	/** Only when the payload says so: a missing time means "unknown", not "all day". */
	allDay: boolean;
	notes: string | null;
	/** The calendar an entry belongs to ("Work", "Family"), from a calendar tool. */
	calendar: string | null;
	/** The calendar's color as `#rrggbb`, drawn as a bar beside the entry. */
	color: string | null;
};

/** Events starting on one day, so a busy day shows its date once. */
export type EventDay = { date: string; events: EventItem[] };

export type EventMonth = { key: string; days: EventDay[] };

export type EventList = {
	title: string | null;
	events: EventItem[];
	months: EventMonth[];
	total: number;
	/** The payload's (valid) venue zone, so "today" is judged where the events happen. */
	timeZone: string | null;
};

const MAX_EVENTS = 50;
const MAX_LINEUP = 6;

const rec = (v: unknown): Record<string, unknown> | null =>
	typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
const str = (v: unknown): string | null =>
	typeof v === 'string' && v.trim()
		? v.replace(/\s+/g, ' ').trim()
		: typeof v === 'number'
			? String(v)
			: null;

function webUrl(v: unknown): string | null {
	const s = str(v);
	return s && URL.canParse(s) && /^https?:$/.test(new URL(s).protocol) ? new URL(s).href : null;
}

const HEX_RE = /^#?([0-9a-f]{3}|[0-9a-f]{6})(?:[0-9a-f]{2})?$/i;

/** A hex color (`#abc`, `#aabbcc`, alpha ignored), normalized to `#aabbcc`. */
export function hexColor(v: unknown): string | null {
	const m = typeof v === 'string' ? HEX_RE.exec(v.trim()) : null;
	if (!m) return null;
	const hex = m[1].length === 3 ? [...m[1]].map((c) => c + c).join('') : m[1];
	return `#${hex.toLowerCase()}`;
}

const TIME_RE = /^(\d{1,2}):(\d{2})/;

function hhmm(v: unknown): string | null {
	const m = typeof v === 'string' ? TIME_RE.exec(v.trim()) : null;
	return m && +m[1] < 24 && +m[2] < 60 ? `${m[1].padStart(2, '0')}:${m[2]}` : null;
}

function isValidZone(tz: string): boolean {
	try {
		new Intl.DateTimeFormat('en', { timeZone: tz });
		return true;
	} catch {
		return false;
	}
}

/** A date, a wall-clock date-time, or an instant (with offset) converted into `timeZone`. */
export function parseMoment(v: unknown, timeZone?: string): Moment | null {
	const s = typeof v === 'string' ? v.trim() : '';
	const date = isoDay(s);
	if (!date) return null;
	const rest = s.slice(10);
	if (!rest) return { date, time: null };
	if (!/^[T ]\d{1,2}:\d{2}/.test(rest)) return null;
	if (/(?:Z|[+-]\d{2}:?\d{2})$/i.test(rest)) {
		const at = Date.parse(s.replace(' ', 'T'));
		if (Number.isNaN(at)) return null;
		const parts = Object.fromEntries(
			new Intl.DateTimeFormat('en-CA', {
				timeZone,
				year: 'numeric',
				month: '2-digit',
				day: '2-digit',
				hour: '2-digit',
				minute: '2-digit',
				hourCycle: 'h23'
			})
				.formatToParts(at)
				.map((p) => [p.type, p.value])
		);
		return {
			date: `${parts.year}-${parts.month}-${parts.day}`,
			time: `${parts.hour}:${parts.minute}`
		};
	}
	return { date, time: hhmm(rest.slice(1)) };
}

function statusOf(v: unknown, price: string | null): EventStatus | null {
	const s = str(v)
		?.toLowerCase()
		.replace(/[\s_-]+/g, '');
	if (s) {
		if (/soldout|ausverkauft/.test(s)) return 'soldout';
		if (/few|limited|lastticket|almost/.test(s)) return 'few';
		if (/cancel|abgesagt/.test(s)) return 'cancelled';
		if (/postpone|verschoben|rescheduled/.test(s)) return 'postponed';
		if (/^free$/.test(s)) return 'free';
	}
	return price && /^(free|kostenlos|gratis|0([.,]00)?\s*\D*)$/i.test(price) ? 'free' : null;
}

function lineupOf(v: unknown): string[] {
	const list = Array.isArray(v) ? v : typeof v === 'string' ? v.split(/\s*[,;]\s*/) : [];
	return list
		.map((a) => str(a) ?? str(rec(a)?.name))
		.filter((a): a is string => a !== null)
		.slice(0, MAX_LINEUP);
}

function imageOf(v: unknown): string | null {
	const s = typeof v === 'string' ? v.trim() : '';
	return inlineImageUrl(s) ?? (normalizeImageUrl(s) ? s : null);
}

function parseEvent(v: unknown, i: number, timeZone: string | undefined): EventItem | null {
	const e = rec(v);
	if (!e) return null;
	const title = str(e.title) ?? str(e.name);
	const start = parseMoment(e.start ?? e.date ?? e.startDate, timeZone);
	if (!title || !start) return null;
	const allDay = e.allDay === true || e.isAllDay === true;
	// A separate `time` field ("20:00") completes a date-only start.
	if (!start.time && !allDay) start.time = hhmm(e.time ?? e.startTime);
	if (allDay) start.time = null;
	let end = parseMoment(e.end ?? e.endDate, timeZone);
	// All-day ends are often exclusive (`end` = the next midnight): keep the last day.
	if (allDay && end?.time === '00:00') end = { date: addDays(end.date, -1), time: null };
	else if (allDay && end) end.time = null;
	if (!end && hhmm(e.endTime)) end = { date: start.date, time: hhmm(e.endTime) };
	if (end && (end.date < start.date || (end.date === start.date && end.time === start.time)))
		end = null;
	const venueRec = rec(e.venue) ?? rec(e.location);
	const price = str(e.price);
	const calendarRec = rec(e.calendar);
	return {
		key: str(e.id) ?? `${start.date}-${i}`,
		title,
		start,
		end,
		venue: str(venueRec?.name) ?? str(e.venue) ?? str(e.location),
		city: str(venueRec?.city) ?? str(e.city),
		lineup: lineupOf(e.lineup ?? e.artists ?? e.performers ?? e.support).filter(
			(a) => a.toLowerCase() !== title.toLowerCase()
		),
		category: str(e.category) ?? str(e.type),
		image: imageOf(e.image ?? e.imageUrl ?? e.poster ?? e.thumbnail),
		url: webUrl(e.url ?? e.tickets ?? e.ticketUrl ?? e.link),
		price,
		status: statusOf(e.status, price),
		doors: hhmm(e.doors),
		allDay,
		notes: str(e.notes) ?? str(e.description),
		calendar: str(calendarRec?.title) ?? str(calendarRec?.name) ?? str(e.calendar),
		color: hexColor(e.color ?? calendarRec?.color)
	};
}

export const sortKey = (m: Moment) => `${m.date}T${m.time ?? '00:00'}`;

export function parseEvents(code: string, viewerTimeZone?: string): EventList | null {
	let parsed: unknown;
	try {
		parsed = JSON.parse(code);
	} catch {
		return null;
	}
	const root = rec(parsed);
	const list = Array.isArray(parsed) ? parsed : (root?.events ?? root?.items);
	if (!Array.isArray(list)) return null;
	const tzIn = str(root?.timeZone);
	const venueZone = tzIn && isValidZone(tzIn) ? tzIn : null;
	const timeZone = venueZone ?? viewerTimeZone;

	const all = list
		.map((e, i) => parseEvent(e, i, timeZone))
		.filter((e): e is EventItem => e !== null)
		.sort((a, b) => sortKey(a.start).localeCompare(sortKey(b.start)));
	// An empty list is an answer ("nothing on"); entries that are all unreadable are not.
	if (all.length === 0 && list.length > 0) return null;
	const events = all.slice(0, MAX_EVENTS);

	const months: EventMonth[] = [];
	for (const event of events) {
		const key = event.start.date.slice(0, 7);
		if (months.at(-1)?.key !== key) months.push({ key, days: [] });
		const days = months.at(-1)!.days;
		if (days.at(-1)?.date !== event.start.date) days.push({ date: event.start.date, events: [] });
		days.at(-1)!.events.push(event);
	}
	return { title: str(root?.title), events, months, total: all.length, timeZone: venueZone };
}

/**
 * Whether a list is calendar entries (from a calendar tool) rather than things to buy tickets
 * for: most entries carry a calendar or colour. A stray `color` on a ticketed list (prices,
 * posters, ticket status) keeps it a list of events.
 */
export function isCalendarList(events: readonly EventItem[]): boolean {
	const entries = events.filter((e) => e.calendar || e.color).length;
	const tickets = events.filter((e) => e.price || e.image || e.status).length;
	return entries > 0 && entries > tickets;
}
