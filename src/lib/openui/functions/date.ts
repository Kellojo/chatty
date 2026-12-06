/**
 * Dates as calendar days: "YYYY-MM-DD" is a day wherever the reader is; an ISO
 * date-time or a timestamp falls on its day in the reader's time zone. Results
 * are "YYYY-MM-DD"; an unreadable date gives null.
 */
import { defineFunction } from '@openuidev/lang-core';
import { z } from 'zod';
import { dateArg, toInt } from './helpers.js';

const DAY = 86_400_000;
const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

export interface ParsedDate {
	/** Days since 1970-01-01 of the calendar day. */
	day: number;
	/** The moment, when the input had a time (an ISO date-time or a timestamp). */
	instant: Date | null;
}

export function parseDate(value: unknown): ParsedDate | null {
	if (typeof value === 'string') {
		const m = DATE_ONLY.exec(value.trim());
		if (m) {
			const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
			const utc = Date.UTC(y, mo - 1, d);
			const check = new Date(utc);
			if (check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) return null;
			return { day: utc / DAY, instant: null };
		}
	} else if (typeof value !== 'number' && !(value instanceof Date)) {
		return null;
	}
	if (typeof value === 'string' && value.trim() === '') return null;
	const instant = new Date(value);
	if (Number.isNaN(instant.getTime())) return null;
	return {
		day: Date.UTC(instant.getFullYear(), instant.getMonth(), instant.getDate()) / DAY,
		instant
	};
}

/** "YYYY-MM-DD" of a day number, or null outside the Date range. */
export function isoDay(day: number): string | null {
	const d = new Date(day * DAY);
	return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
}

/** [year, month (0-11), day] of a day number. */
function ymd(day: number): [number, number, number] {
	const d = new Date(day * DAY);
	return [d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()];
}

/** Day number of the Monday on or before `day`. */
export const mondayOf = (day: number) => day - ((new Date(day * DAY).getUTCDay() + 6) % 7);

const STYLES: Record<string, Intl.DateTimeFormatOptions> = {
	date: { month: 'short', day: 'numeric', year: 'numeric' },
	short: { month: 'short', day: 'numeric' },
	long: { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' },
	weekday: { weekday: 'short' },
	month: { month: 'short', year: 'numeric' },
	time: { hour: 'numeric', minute: '2-digit' },
	datetime: { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }
};

export const FormatDate = defineFunction({
	name: 'FormatDate',
	description: 'time/datetime need a time',
	params: z.object({
		date: dateArg(),
		style: z
			.enum(['date', 'short', 'long', 'weekday', 'month', 'time', 'datetime', 'iso'])
			.optional()
	}),
	returns: z.string().nullable(),
	fn: ({ date, style }) => {
		const parsed = parseDate(date);
		if (!parsed) return null;
		const key = typeof style === 'string' && Object.hasOwn(STYLES, style) ? style : 'date';
		if (style === 'iso') return isoDay(parsed.day);
		// A plain date is formatted as that day in UTC, so no zone moves it a day.
		return (parsed.instant ?? new Date(parsed.day * DAY)).toLocaleString(undefined, {
			...STYLES[key],
			...(parsed.instant ? {} : { timeZone: 'UTC' })
		});
	}
});

export const AddDays = defineFunction({
	name: 'AddDays',
	description: '',
	params: z.object({ date: dateArg(), days: z.number() }),
	returns: z.string().nullable(),
	fn: ({ date, days }) => {
		const parsed = parseDate(date);
		return parsed ? isoDay(parsed.day + toInt(days, 0)) : null;
	}
});

export const AddMonths = defineFunction({
	name: 'AddMonths',
	description: 'Jan 31 + 1 → Feb 28',
	params: z.object({ date: dateArg(), months: z.number() }),
	returns: z.string().nullable(),
	fn: ({ date, months }) => {
		const parsed = parseDate(date);
		if (!parsed) return null;
		const [y, m, d] = ymd(parsed.day);
		const target = m + toInt(months, 0);
		const last = new Date(Date.UTC(y, target + 1, 0)).getUTCDate();
		return isoDay(Date.UTC(y, target, Math.min(d, last)) / DAY);
	}
});

export const DaysBetween = defineFunction({
	name: 'DaysBetween',
	description: '',
	params: z.object({ from: dateArg(), to: dateArg() }),
	returns: z.number().nullable(),
	fn: ({ from, to }) => {
		const [a, b] = [parseDate(from), parseDate(to)];
		return a && b ? b.day - a.day : null;
	}
});

export const MonthsBetween = defineFunction({
	name: 'MonthsBetween',
	description: 'whole months',
	params: z.object({ from: dateArg(), to: dateArg() }),
	returns: z.number().nullable(),
	fn: ({ from, to }) => {
		const [a, b] = [parseDate(from), parseDate(to)];
		if (!a || !b) return null;
		const [y1, m1, d1] = ymd(a.day);
		const [y2, m2, d2] = ymd(b.day);
		let months = (y2 - y1) * 12 + (m2 - m1);
		if (months > 0 && d2 < d1) months -= 1;
		if (months < 0 && d2 > d1) months += 1;
		return months;
	}
});

export const StartOf = defineFunction({
	name: 'StartOf',
	description: 'week starts Monday',
	params: z.object({ date: dateArg(), unit: z.enum(['week', 'month', 'year']) }),
	returns: z.string().nullable(),
	fn: ({ date, unit }) => {
		const parsed = parseDate(date);
		if (!parsed) return null;
		if (unit === 'week') return isoDay(mondayOf(parsed.day));
		const [y, m] = ymd(parsed.day);
		if (unit === 'month') return isoDay(Date.UTC(y, m, 1) / DAY);
		if (unit === 'year') return isoDay(Date.UTC(y, 0, 1) / DAY);
		return null;
	}
});

export const dateFunctions = [FormatDate, AddDays, AddMonths, DaysBetween, MonthsBetween, StartOf];
