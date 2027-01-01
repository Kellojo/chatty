/**
 * Payload parsing for the flights widget: one flight, or several options to
 * compare. An option is what one price buys: a leg per direction, each with its
 * airports, times and stops. Only what the payload says is kept: an unknown
 * duration, price or number of stops stays null, so the widget never guesses.
 *
 * Times are the wall-clock times at each airport, as on a ticket: an offset
 * (`…+01:00`) is never converted to the viewer's zone, only used to work out a
 * missing duration.
 */

import { addDays, daysBetween, isoDay } from './mealplan-payload.js';

export type Airport = { code: string | null; name: string | null };

/** A local date and time; either may be unknown. */
export type FlightTime = { date: string | null; time: string | null };

export type FlightStop = { airport: Airport; layover: string | null };

export type FlightLeg = {
	from: Airport;
	to: Airport;
	depart: FlightTime;
	arrive: FlightTime;
	/** Calendar days between departure and arrival ("+1"); 0 when unknown. */
	dayShift: number;
	airline: string | null;
	flight: string | null;
	duration: string | null;
	minutes: number | null;
	/** 0 is direct; null is unknown. */
	stopCount: number | null;
	/** The stops that are named, which may be fewer than `stopCount`. */
	stops: FlightStop[];
};

export type FlightOption = {
	key: string;
	legs: FlightLeg[];
	price: string | null;
	cabin: string | null;
	bags: string | null;
	notes: string | null;
	url: string | null;
	cheapest: boolean;
	fastest: boolean;
};

export type FlightSort = 'price' | 'duration' | 'departure';

export type FlightList = {
	title: string | null;
	options: FlightOption[];
	/** Entries that couldn't be read, so a shorter list doesn't pass for a full one. */
	skipped: number;
	/** The first leg's airports when every option flies them, else null. */
	route: { from: Airport; to: Airport } | null;
	/** Each leg's date when every option has the same ones, else null. */
	dates: string[] | null;
	/** What the options can be ordered by: only what all of them have and where they differ. */
	sorts: FlightSort[];
};

const MAX_OPTIONS = 30;
const MAX_LEGS = 6;
const MAX_STOPS = 4;

const rec = (v: unknown): Record<string, unknown> | null =>
	typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
const str = (v: unknown): string | null =>
	typeof v === 'string' && v.trim()
		? v.replace(/\s+/g, ' ').trim()
		: typeof v === 'number' && Number.isFinite(v)
			? String(v)
			: null;

function webUrl(v: unknown): string | null {
	const s = str(v);
	return s && URL.canParse(s) && /^https?:$/.test(new URL(s).protocol) ? new URL(s).href : null;
}

/** `BER`, `Berlin (BER)`, `BER Berlin`, `Berlin` or `{ code, city }`. */
function parseAirport(v: unknown): Airport | null {
	const o = rec(v);
	if (o) {
		const code = str(o.code) ?? str(o.iata);
		const name = str(o.city) ?? str(o.name);
		return code || name ? { code, name } : null;
	}
	const s = str(v);
	if (!s) return null;
	if (/^[A-Z]{3}$/.test(s)) return { code: s, name: null };
	const last = /^(.+?)[\s,]*(?:\(([A-Z]{3})\)|\s([A-Z]{3}))$/.exec(s);
	if (last) return { code: last[2] ?? last[3], name: last[1] };
	const first = /^([A-Z]{3})[\s,–-]+(.+)$/.exec(s);
	if (first) return { code: first[1], name: first[2].replace(/^\((.*)\)$/, '$1') };
	return { code: null, name: s };
}

export const airportCode = (a: Airport): string => a.code ?? a.name ?? '';
export const airportName = (a: Airport): string => a.name ?? a.code ?? '';
/** `Berlin (BER)`, or whichever half there is. */
export const fullAirport = (a: Airport): string =>
	a.code && a.name ? `${a.name} (${a.code})` : airportCode(a);

const samePlace = (a: Airport, b: Airport): boolean =>
	(!!a.code && a.code === b.code) || (!!a.name && a.name.toLowerCase() === b.name?.toLowerCase());

/** The same place with the name one option gave and another left out. */
const mergePlace = (a: Airport, b: Airport): Airport => ({
	code: a.code === b.code || !b.code ? a.code : a.code && b.code ? null : (a.code ?? b.code),
	name: a.name ?? b.name
});

const TIME_RE =
	/^(\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?\s*(?:([ap])\.?m\.?)?\s*(?:\(?\+(\d)(?:\s*days?)?\)?)?$/i;
const OFFSET_RE = /\s*(Z|[+-]\d{2}:?\d{2})$/i;

/** `2026-12-18T06:55`, with an offset or without, a date, or just `06:55` (also `6:55 PM`, `09:30+1`). */
function parseTime(
	v: unknown,
	departDate?: string | null
): FlightTime & { instant: number | null } {
	const s = str(v) ?? '';
	const date = isoDay(s);
	let rest = date ? s.slice(10).replace(/^[T\s]+/, '') : s;
	// `Z` is mostly a habit on what is really a local time, so only a real offset counts.
	const offset = date ? OFFSET_RE.exec(rest)?.[1] : undefined;
	if (offset) rest = rest.replace(OFFSET_RE, '');
	const m = TIME_RE.exec(rest);
	let hour = m ? +m[1] : NaN;
	if (m?.[3]) hour = (hour % 12) + (m[3].toLowerCase() === 'p' ? 12 : 0);
	const time = m && hour < 24 && +m[2] < 60 ? `${String(hour).padStart(2, '0')}:${m[2]}` : null;
	const instant =
		date && time && offset && !/^z$/i.test(offset) ? Date.parse(`${date}T${time}${offset}`) : NaN;
	return {
		date: date ?? (time && m?.[4] && departDate ? addDays(departDate, +m[4]) : null),
		time,
		instant: Number.isFinite(instant) ? instant : null
	};
}

/** Minutes in `3h 35m`, `3 hrs 35 min`, `3:35`, `PT3H35M`, `95 min` or a number of minutes. */
function parseMinutes(v: unknown): number | null {
	if (typeof v === 'number') return Number.isFinite(v) && v > 0 ? Math.round(v) : null;
	const s = str(v)?.toLowerCase();
	if (!s) return null;
	const clock = /^(\d{1,2}):(\d{2})(?:\s*h)?$/.exec(s);
	const m =
		clock ??
		/^(?:pt)?\s*(?:(\d+)\s*(?:h|hrs?|hours?|std\.?))?\s*(?:(\d+)\s*(?:m|mins?|minutes?)?)?$/.exec(
			s
		);
	if (!m || /^\d+$/.test(s)) return null;
	return +(m[1] ?? 0) * 60 + +(m[2] ?? 0) || null;
}

const minutesText = (n: number): string =>
	[n >= 60 && `${Math.floor(n / 60)}h`, (n % 60 || n < 60) && `${n % 60}m`]
		.filter(Boolean)
		.join(' ');

/** A duration in one style when it can be read, else as written ("overnight"). */
function durationText(v: unknown): string | null {
	const minutes = parseMinutes(v);
	return minutes ? minutesText(minutes) : str(v);
}

function parseStops(v: unknown): Pick<FlightLeg, 'stopCount' | 'stops'> {
	if (typeof v === 'number')
		return { stopCount: Number.isInteger(v) && v >= 0 ? v : null, stops: [] };
	if (typeof v === 'string') {
		if (/^(direct|non-?stop)$/i.test(v.trim())) return { stopCount: 0, stops: [] };
		const count = /^(\d)(?:\s*stops?)?$/i.exec(v.trim());
		if (count) return { stopCount: +count[1], stops: [] };
	}
	const list = Array.isArray(v) ? v : str(v) ? [v] : null;
	if (!list) return { stopCount: null, stops: [] };
	const stops = list
		.map((s): FlightStop | null => {
			const o = rec(s);
			const airport = parseAirport(o?.airport ?? o?.at ?? s);
			return airport && { airport, layover: durationText(o?.layover ?? o?.duration) };
		})
		.filter((s): s is FlightStop => s !== null);
	// Entries that can't be read are still stops: never call such a flight direct.
	return { stopCount: list.length, stops: stops.slice(0, MAX_STOPS) };
}

function parseLeg(v: unknown, option: Record<string, unknown>): FlightLeg | null {
	const l = rec(v);
	const from = parseAirport(l?.from);
	const to = parseAirport(l?.to);
	if (!l || !from || !to) return null;
	const depart = parseTime(l.depart ?? l.departure);
	const arrive = parseTime(l.arrive ?? l.arrival, depart.date);
	const elapsed =
		depart.instant !== null && arrive.instant !== null
			? (arrive.instant - depart.instant) / 60_000
			: 0;
	const duration = durationText(l.duration) ?? (elapsed > 0 ? minutesText(elapsed) : null);
	return {
		from,
		to,
		depart: { date: depart.date, time: depart.time },
		arrive: { date: arrive.date, time: arrive.time },
		dayShift: depart.date && arrive.date ? daysBetween(depart.date, arrive.date) : 0,
		airline: str(l.airline) ?? str(option.airline),
		flight: str(l.flight) ?? str(l.flightNumber),
		duration,
		minutes: parseMinutes(duration),
		...parseStops(l.stops)
	};
}

function priceText(v: unknown, currency: string | null): string | null {
	if (typeof v !== 'number') return str(v);
	if (!Number.isFinite(v)) return null;
	if (!currency) return String(v);
	try {
		return new Intl.NumberFormat(undefined, {
			style: 'currency',
			currency,
			minimumFractionDigits: Number.isInteger(v) ? 0 : 2
		}).format(v);
	} catch {
		return `${v} ${currency}`;
	}
}

/**
 * A price's amount and everything written around it ("€", "€ p.p."). Two prices
 * only compare when the rest matches: €189 per person isn't less than €300 for two.
 */
function parsePrice(price: string | null): { amount: number; unit: string } | null {
	const number = price && /\d+(?:[.,'’\s]\d+)*/.exec(price)?.[0];
	if (!price || !number) return null;
	// The last separator marks decimals only when one or two digits follow it.
	const m = /^(.*?)(?:[.,](\d{1,2}))?$/.exec(number)!;
	return {
		amount: Number(`${m[1].replace(/\D/g, '')}.${m[2] ?? 0}`),
		unit: price.replace(number, ' ').replace(/\s+/g, ' ').trim().toLowerCase()
	};
}

const totalMinutes = (o: FlightOption): number | null =>
	o.legs.reduce<number | null>(
		(sum, l) => (sum === null || l.minutes === null ? null : sum + l.minutes),
		0
	);

const departure = (o: FlightOption): string | null => {
	const { date, time } = o.legs[0].depart;
	return date && time ? `${date}T${time}` : null;
};

/** Each option's value for a sort; null unless all have one and they aren't all the same. */
function comparable<T>(values: (T | null)[]): T[] | null {
	return values.every((v) => v !== null) && new Set(values).size > 1 ? (values as T[]) : null;
}

function sortValues(options: FlightOption[], sort: FlightSort): (number | string)[] | null {
	if (sort === 'duration') return comparable(options.map(totalMinutes));
	if (sort === 'departure') return comparable(options.map(departure));
	const prices = options.map((o) => parsePrice(o.price));
	return new Set(prices.map((p) => p?.unit)).size === 1
		? comparable(prices.map((p) => p?.amount ?? null))
		: null;
}

/** The options in a chosen order, equal ones as listed; as the payload lists them without one. */
export function sortFlights(options: FlightOption[], sort: FlightSort | null): FlightOption[] {
	const values = sort && sortValues(options, sort);
	if (!values) return options;
	return options
		.map((option, i) => ({ option, value: values[i] }))
		.sort((a, b) => (a.value < b.value ? -1 : a.value > b.value ? 1 : 0))
		.map((o) => o.option);
}

/** Whether an option flies somewhere and back (also from or to another airport of the city). */
export const isRoundTrip = ({ legs }: FlightOption): boolean =>
	legs.length === 2 && samePlace(legs[0].from, legs[1].to) && samePlace(legs[0].to, legs[1].from);

function parseOption(v: unknown, i: number): FlightOption | null {
	const o = rec(v);
	if (!o) return null;
	// One direction written flat, without `legs`, is a single leg.
	const list = Array.isArray(o.legs) ? o.legs : [o];
	const legs = list.map((l) => parseLeg(l, o)).filter((l): l is FlightLeg => l !== null);
	// Half a trip next to its full price would mislead.
	if (legs.length === 0 || legs.length < list.length) return null;
	return {
		key: `flight-${i}`,
		legs: legs.slice(0, MAX_LEGS),
		price: priceText(o.price, str(o.currency)),
		cabin: str(o.cabin),
		bags: str(o.bags) ?? str(o.baggage),
		notes: str(o.notes),
		url: webUrl(o.url ?? o.link),
		cheapest: false,
		fastest: false
	};
}

export function parseFlights(code: string): FlightList | null {
	let parsed: unknown;
	try {
		parsed = JSON.parse(code);
	} catch {
		return null;
	}
	const root = rec(parsed);
	const list = Array.isArray(parsed) ? parsed : root?.flights;
	if (!Array.isArray(list)) return null;
	const options = list
		.slice(0, MAX_OPTIONS)
		.map(parseOption)
		.filter((o): o is FlightOption => o !== null);
	// An empty list is an answer ("no flights"); entries that are all unreadable are not.
	if (options.length === 0 && list.length > 0) return null;

	const first = options[0]?.legs[0];
	const shared =
		!!first &&
		options.every(
			(o) => samePlace(o.legs[0].from, first.from) && samePlace(o.legs[0].to, first.to)
		);
	const route = shared
		? {
				from: options.map((o) => o.legs[0].from).reduce(mergePlace),
				to: options.map((o) => o.legs[0].to).reduce(mergePlace)
			}
		: null;

	const datesOf = (o: FlightOption) => o.legs.map((l) => l.depart.date);
	const firstDates = options[0] ? datesOf(options[0]) : [];
	const sameDates = options.every((o) => datesOf(o).join() === firstDates.join());
	const dates =
		sameDates && firstDates.length > 0 && firstDates.every((d) => d !== null) ? firstDates : null;

	const prices = sortValues(options, 'price') as number[] | null;
	// Flights to different places aren't faster than each other.
	const durations =
		route && options.every((o) => o.legs.length === options[0].legs.length)
			? (sortValues(options, 'duration') as number[] | null)
			: null;
	options.forEach((o, i) => {
		o.cheapest = !!prices && prices[i] === Math.min(...prices);
		o.fastest = !!durations && durations[i] === Math.min(...durations);
	});

	return {
		title: str(root?.title),
		options,
		skipped: Math.min(list.length, MAX_OPTIONS) - options.length,
		route,
		dates,
		sorts: (['price', 'duration', 'departure'] as const).filter((s) => sortValues(options, s))
	};
}

/**
 * A price's figure and the words after it, to set them apart: `€189 per person`
 * is "€189" and "per person". A price that reads otherwise stays whole.
 */
export function splitPrice(price: string): { figure: string; rest: string | null } {
	const m =
		/^((?:[^\d\s]{1,4}\s?)?\d+(?:[.,'’\s]\d+)*(?:\s?(?:[€$£¥]|[A-Z]{3}\b))?)\s*(?![A-Z]{3}\b)(?=[(/]|(?<=\s)\p{L})(.+)$/u.exec(
			price
		);
	return m ? { figure: m[1], rest: m[2] } : { figure: price, rest: null };
}

/**
 * The first `n` options of a folded list, in order, but never without the
 * cheapest and the fastest: folding must not hide what the list is scanned for.
 */
export function foldFlights(options: FlightOption[], n: number): FlightOption[] {
	const keep = new Set(
		[options.find((o) => o.cheapest), options.find((o) => o.fastest)].filter((o) => o !== undefined)
	);
	for (const o of options) if (keep.size < n) keep.add(o);
	return options.filter((o) => keep.has(o));
}

/** "Direct", "1 stop", "2 stops"; null when the payload doesn't say. */
export const stopsText = (leg: FlightLeg): string | null =>
	leg.stopCount === null
		? null
		: leg.stopCount === 0
			? 'Direct'
			: `${leg.stopCount} ${leg.stopCount === 1 ? 'stop' : 'stops'}`;
