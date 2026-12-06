import { describe, expect, it } from 'vitest';
import {
	AddDays,
	AddMonths,
	DaysBetween,
	FormatDate,
	MonthsBetween,
	StartOf,
	parseDate
} from './date.js';
import { call } from './test-utils.js';

describe('parseDate', () => {
	it('reads plain dates as calendar days, else null', () => {
		expect(parseDate('1970-01-02')).toEqual({ day: 1, instant: null });
		expect(parseDate('2026-02-30')).toBeNull();
		expect(parseDate('soon')).toBeNull();
		expect(parseDate('')).toBeNull();
		expect(parseDate(null)).toBeNull();
		expect(parseDate({})).toBeNull();
		expect(parseDate(0)?.instant).toEqual(new Date(0));
	});
});

describe('date functions', () => {
	it('FormatDate formats a plain date as that day anywhere', () => {
		const utc = (options: Intl.DateTimeFormatOptions) =>
			new Date(Date.UTC(2026, 9, 9)).toLocaleString(undefined, { ...options, timeZone: 'UTC' });
		expect(call(FormatDate, { date: '2026-10-09' })).toBe(
			utc({ month: 'short', day: 'numeric', year: 'numeric' })
		);
		expect(call(FormatDate, { date: '2026-10-09', style: 'weekday' })).toBe(
			utc({ weekday: 'short' })
		);
		expect(call(FormatDate, { date: '2026-10-09', style: 'iso' })).toBe('2026-10-09');
		expect(call(FormatDate, { date: '2026-10-09', style: 'bogus' })).toBe(
			utc({ month: 'short', day: 'numeric', year: 'numeric' })
		);
	});

	it('FormatDate formats a moment in the local zone', () => {
		const at = new Date(2026, 9, 9, 21, 30);
		expect(call(FormatDate, { date: at.getTime(), style: 'time' })).toBe(
			at.toLocaleString(undefined, { hour: 'numeric', minute: '2-digit' })
		);
		expect(call(FormatDate, { date: at.toISOString(), style: 'iso' })).toBe('2026-10-09');
		expect(call(FormatDate, { date: 'not a date' })).toBeNull();
	});

	it('AddDays and AddMonths move dates', () => {
		expect(call(AddDays, { date: '2026-12-30', days: 3 })).toBe('2027-01-02');
		expect(call(AddDays, { date: '2026-03-01', days: -1 })).toBe('2026-02-28');
		expect(call(AddDays, { date: '2026-03-01', days: 'x' })).toBe('2026-03-01');
		expect(call(AddMonths, { date: '2026-01-31', months: 1 })).toBe('2026-02-28');
		expect(call(AddMonths, { date: '2024-01-31', months: 1 })).toBe('2024-02-29');
		expect(call(AddMonths, { date: '2026-11-15', months: -12 })).toBe('2025-11-15');
		expect(call(AddDays, { date: 'nope', days: 1 })).toBeNull();
		expect(call(AddDays, { date: '2026-01-01', days: 1e12 })).toBeNull();
		expect(call(AddMonths, { date: null, months: 1 })).toBeNull();
	});

	it('DaysBetween and MonthsBetween count calendar units', () => {
		expect(call(DaysBetween, { from: '2026-01-01', to: '2026-03-01' })).toBe(59);
		expect(call(DaysBetween, { from: '2026-03-01', to: '2026-01-01' })).toBe(-59);
		expect(call(MonthsBetween, { from: '2000-05-20', to: '2026-05-19' })).toBe(311);
		expect(call(MonthsBetween, { from: '2000-05-20', to: '2026-05-20' })).toBe(312);
		expect(call(MonthsBetween, { from: '2026-05-20', to: '2026-03-21' })).toBe(-1);
		expect(call(DaysBetween, { from: 'x', to: '2026-01-01' })).toBeNull();
		expect(call(MonthsBetween, { from: '2026-01-01', to: [] })).toBeNull();
	});

	it('StartOf finds the week (Monday), month or year start', () => {
		// 2026-12-05 is a Saturday.
		expect(call(StartOf, { date: '2026-12-05', unit: 'week' })).toBe('2026-11-30');
		expect(call(StartOf, { date: '2026-11-30', unit: 'week' })).toBe('2026-11-30');
		expect(call(StartOf, { date: '2026-12-06', unit: 'week' })).toBe('2026-11-30');
		expect(call(StartOf, { date: '2026-12-05', unit: 'month' })).toBe('2026-12-01');
		expect(call(StartOf, { date: '2026-12-05', unit: 'year' })).toBe('2026-01-01');
		expect(call(StartOf, { date: '2026-12-05', unit: 'decade' })).toBeNull();
		expect(call(StartOf, { date: 'x', unit: 'week' })).toBeNull();
	});
});
