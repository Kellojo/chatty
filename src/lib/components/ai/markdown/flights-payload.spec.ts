import { describe, expect, it } from 'vitest';
import {
	foldFlights,
	isRoundTrip,
	parseFlights,
	sortFlights,
	splitPrice,
	stopsText
} from './flights-payload.js';

const leg = (over: object = {}) => ({ from: 'Berlin (BER)', to: 'Lisbon (LIS)', ...over });
const parse = (flights: unknown[], title?: string) =>
	parseFlights(JSON.stringify({ flights, title }));
const firstLeg = (over: object) => parse([{ legs: [leg(over)] }])!.options[0].legs[0];

describe('flights-payload', () => {
	it('rejects what it cannot read and keeps an empty list', () => {
		expect(parseFlights('{')).toBeNull();
		expect(parseFlights('{"title":"x"}')).toBeNull();
		expect(parse([{ price: '€10' }])).toBeNull();
		expect(parse([])?.options).toEqual([]);
	});

	it('drops an option with an unreadable leg instead of showing half a trip at full price', () => {
		const list = parse([
			{ legs: [leg(), { from: 'LIS' }], price: '€50' },
			{ legs: [leg()], price: '€80' }
		]);
		expect(list?.options.map((o) => o.price)).toEqual(['€80']);
		expect(list?.skipped).toBe(1);
	});

	it('reads airports in the usual spellings', () => {
		const from = (v: unknown) => firstLeg({ from: v }).from;
		expect(from('BER')).toEqual({ code: 'BER', name: null });
		expect(from('Berlin (BER)')).toEqual({ code: 'BER', name: 'Berlin' });
		expect(from('Berlin BER')).toEqual({ code: 'BER', name: 'Berlin' });
		expect(from('BER Berlin')).toEqual({ code: 'BER', name: 'Berlin' });
		expect(from('New York')).toEqual({ code: null, name: 'New York' });
		expect(from({ code: 'BER', city: 'Berlin' })).toEqual({ code: 'BER', name: 'Berlin' });
	});

	it('keeps local times whatever the offset, and counts the days to arrival', () => {
		const overnight = firstLeg({
			depart: '2026-12-18T22:15+01:00',
			arrive: '2026-12-19T06:00+08:00'
		});
		expect(overnight.depart).toEqual({ date: '2026-12-18', time: '22:15' });
		expect(overnight.arrive).toEqual({ date: '2026-12-19', time: '06:00' });
		expect(overnight.dayShift).toBe(1);
		// Only offsets tell the real elapsed time.
		expect(overnight.duration).toBe('45m');
		expect(firstLeg({ depart: '2026-12-18T06:55Z', arrive: '2026-12-18T09:30Z' })).toMatchObject({
			depart: { time: '06:55' },
			duration: null
		});
	});

	it('reads am/pm and "+1" times', () => {
		const l = firstLeg({ depart: '2026-12-18 6:55 PM', arrive: '12:10 am +1' });
		expect(l.depart.time).toBe('18:55');
		expect(l.arrive).toEqual({ date: '2026-12-19', time: '00:10' });
		expect(l.dayShift).toBe(1);
	});

	it('shows durations in one style and leaves unknown ones out', () => {
		const text = (duration: unknown) => firstLeg({ duration }).duration;
		expect(text('3 hrs 35 min')).toBe('3h 35m');
		expect(text('PT3H35M')).toBe('3h 35m');
		expect(text(215)).toBe('3h 35m');
		expect(text('3:05')).toBe('3h 5m');
		expect(text('2h')).toBe('2h');
		expect(text('about 3 hours')).toBe('about 3 hours');
		expect(
			firstLeg({ depart: '2026-12-18T06:55', arrive: '2026-12-18T09:30' }).duration
		).toBeNull();
	});

	it('says direct only when told so', () => {
		const text = (stops?: unknown) => stopsText(firstLeg({ stops }));
		expect(text()).toBeNull();
		expect(text(0)).toBe('Direct');
		expect(text([])).toBe('Direct');
		expect(text('non-stop')).toBe('Direct');
		expect(text(1)).toBe('1 stop');
		expect(text('2 stops')).toBe('2 stops');
		expect(text([{ foo: 1 }])).toBe('1 stop');
		expect(firstLeg({ stops: [{ airport: 'Frankfurt (FRA)', layover: 80 }] }).stops).toEqual([
			{ airport: { code: 'FRA', name: 'Frankfurt' }, layover: '1h 20m' }
		]);
		expect(firstLeg({ stops: 'FRA' }).stops).toHaveLength(1);
	});

	it('marks the cheapest and fastest only when every option compares', () => {
		const list = (prices: (string | undefined)[], durations: (string | undefined)[] = []) =>
			parse(prices.map((price, i) => ({ price, legs: [leg({ duration: durations[i] })] })))!;
		const cheapest = (...prices: (string | undefined)[]) =>
			list(prices).options.map((o) => o.cheapest);
		expect(cheapest('€1,249', '€989.50')).toEqual([false, true]);
		expect(cheapest('1.249 €', '989,50 €')).toEqual([false, true]);
		expect(cheapest('€189', '$150')).toEqual([false, false]);
		expect(cheapest('€189 p.p.', '€300 for two')).toEqual([false, false]);
		expect(cheapest('€189', undefined)).toEqual([false, false]);
		expect(cheapest('€189', '€189')).toEqual([false, false]);
		expect(cheapest('€189')).toEqual([false]);
		const both = list(['€1', '€2'], ['3h 35m', '2h 50m']);
		expect(both.options.map((o) => o.fastest)).toEqual([false, true]);
		expect(both.sorts).toEqual(['price', 'duration']);
	});

	it('sorts by what was asked and keeps the given order otherwise', () => {
		const list = parse([
			{ price: '€300', legs: [leg({ depart: '2026-12-18T06:55' })] },
			{ price: '€100', legs: [leg({ depart: '2026-12-18T19:10' })] },
			{ price: '€200', legs: [leg({ depart: '2026-12-18T09:45' })] }
		])!;
		const prices = (sort: Parameters<typeof sortFlights>[1]) =>
			sortFlights(list.options, sort).map((o) => o.price);
		expect(prices(null)).toEqual(['€300', '€100', '€200']);
		expect(prices('price')).toEqual(['€100', '€200', '€300']);
		expect(prices('departure')).toEqual(['€300', '€200', '€100']);
		expect(prices('duration')).toEqual(['€300', '€100', '€200']);
	});

	it('sets the figure of a price apart from the words after it', () => {
		expect(splitPrice('€189 per person')).toEqual({ figure: '€189', rest: 'per person' });
		expect(splitPrice('1.249,50 € p.p.')).toEqual({ figure: '1.249,50 €', rest: 'p.p.' });
		expect(splitPrice('USD 300 (round trip)')).toEqual({ figure: 'USD 300', rest: '(round trip)' });
		expect(splitPrice('€90/person')).toEqual({ figure: '€90', rest: '/person' });
		for (const whole of ['€189', '189 EUR', '€120–180', 'from €189', '120 – 180 €']) {
			expect(splitPrice(whole)).toEqual({ figure: whole, rest: null });
		}
	});

	it('keeps the cheapest option in a folded list', () => {
		const list = parse([300, 400, 500, 600, 100].map((p) => ({ legs: [leg()], price: `€${p}` })))!;
		expect(foldFlights(list.options, 3).map((o) => o.price)).toEqual(['€300', '€400', '€100']);
	});

	it('finds the route and dates the options share', () => {
		const list = parse([
			{ legs: [leg({ depart: '2026-12-18' })] },
			{ legs: [leg({ from: 'BER', to: 'LIS', depart: '2026-12-18T09:45' })] }
		])!;
		expect(list.route?.from).toEqual({ code: 'BER', name: 'Berlin' });
		expect(list.dates).toEqual(['2026-12-18']);
		const apart = parse([{ legs: [leg()] }, { legs: [leg({ to: 'Porto (OPO)' })] }])!;
		expect(apart.route).toBeNull();
		expect(apart.dates).toBeNull();
	});

	it('recognizes a round trip, also back from another airport of the city', () => {
		const trip = (from: string, to: string) =>
			isRoundTrip(
				parse([
					{
						legs: [
							{ from: 'Berlin (BER)', to: 'London (LHR)' },
							{ from, to }
						]
					}
				])!.options[0]
			);
		expect(trip('LHR', 'BER')).toBe(true);
		expect(trip('London (LGW)', 'Berlin (BER)')).toBe(true);
		expect(trip('London (LHR)', 'Madrid (MAD)')).toBe(false);
	});

	it('takes a flat single leg, numeric prices and only web links', () => {
		const [o] = parse([
			{
				from: 'BER',
				to: 'LIS',
				airline: 'TAP',
				price: 189,
				currency: 'EUR',
				url: 'javascript:alert(1)'
			}
		])!.options;
		expect(o.legs).toHaveLength(1);
		expect(o.legs[0].airline).toBe('TAP');
		expect(o.price).toMatch(/189/);
		expect(o.price).toMatch(/€/);
		expect(o.url).toBeNull();
	});
});
