import { describe, expect, it } from 'vitest';
import { isCalendarList, parseEvents, parseMoment } from './events-payload.js';

describe('events-payload', () => {
	it('keeps wall-clock times and converts instants into the given zone', () => {
		expect(parseMoment('2026-11-14')).toEqual({ date: '2026-11-14', time: null });
		expect(parseMoment('2026-11-14T20:00')).toEqual({ date: '2026-11-14', time: '20:00' });
		expect(parseMoment('2026-11-14T23:30:00Z', 'Europe/Berlin')).toEqual({
			date: '2026-11-15',
			time: '00:30'
		});
		expect(parseMoment('tomorrow')).toBeNull();
	});

	it('normalizes fields, status and lineup, and sorts by start', () => {
		const list = parseEvents(
			JSON.stringify({
				title: 'Concerts',
				events: [
					{ title: 'B', start: '2026-12-03T20:00', status: 'Sold Out', url: 'javascript:alert(1)' },
					{
						name: 'A',
						date: '2026-11-09',
						time: '20:00',
						venue: { name: 'Columbiahalle', city: 'Berlin' },
						lineup: 'Modeselektor, Apparat',
						price: 'Free',
						url: 'https://example.com/a'
					}
				]
			})
		);
		expect(list?.events.map((e) => e.title)).toEqual(['A', 'B']);
		expect(list?.events[0]).toMatchObject({
			start: { date: '2026-11-09', time: '20:00' },
			venue: 'Columbiahalle',
			city: 'Berlin',
			lineup: ['Modeselektor', 'Apparat'],
			status: 'free',
			url: 'https://example.com/a'
		});
		expect(list?.events[1]).toMatchObject({ status: 'soldout', url: null });
		expect(list?.months.map((m) => m.key)).toEqual(['2026-11', '2026-12']);
	});

	it('drops ends that are not after the start', () => {
		const list = parseEvents(
			JSON.stringify([{ title: 'X', start: '2026-11-10T20:00', end: '2026-11-09' }])
		);
		expect(list?.events[0].end).toBeNull();
	});

	it('reads calendar fields, groups by day and trims exclusive all-day ends', () => {
		const list = parseEvents(
			JSON.stringify([
				{
					title: 'Trip',
					start: '2026-11-10',
					end: '2026-11-12T00:00',
					allDay: true,
					color: '#F0A'
				},
				{ title: 'A', start: '2026-11-09T09:00', calendar: { name: 'Work', color: '#1badf8ff' } },
				{ title: 'B', start: '2026-11-09T12:00', color: 'red' }
			])
		);
		expect(list?.events[0]).toMatchObject({ calendar: 'Work', color: '#1badf8' });
		expect(list?.events[1].color).toBeNull();
		expect(list?.events[2]).toMatchObject({
			color: '#ff00aa',
			end: { date: '2026-11-11', time: null }
		});
		expect(list?.months[0].days.map((d) => [d.date, d.events.length])).toEqual([
			['2026-11-09', 2],
			['2026-11-10', 1]
		]);
	});

	it('rejects payloads without a usable event', () => {
		expect(parseEvents('nope')).toBeNull();
		expect(parseEvents(JSON.stringify([{ title: 'No date' }]))).toBeNull();
	});

	it('keeps an empty list as an empty answer', () => {
		expect(parseEvents('[]')).toMatchObject({ events: [], months: [], total: 0 });
	});
});

describe('isCalendarList', () => {
	const events = (list: unknown[]) => parseEvents(JSON.stringify(list))!.events;

	it('treats entries from a calendar tool as a calendar', () => {
		expect(
			isCalendarList(
				events([
					{ title: 'Stand-up', start: '2026-12-07T09:30', calendar: 'Work' },
					{ title: 'Dentist', start: '2026-12-07T14:00', color: '#22c55e' }
				])
			)
		).toBe(true);
	});

	it('keeps a ticketed list as events when one entry carries a stray colour', () => {
		expect(
			isCalendarList(
				events([
					{ title: 'Factory Basel', start: '2026-12-06', price: '$85', color: '#e11d48' },
					{ title: 'Knight Club', start: '2026-12-06T20:00', price: '$30' },
					{ title: 'Space Closing', start: '2026-12-06T22:00', price: '$30' }
				])
			)
		).toBe(false);
	});

	it('is not a calendar without any calendar or colour', () => {
		expect(isCalendarList(events([{ title: 'Gig', start: '2026-12-06T20:00' }]))).toBe(false);
	});
});
