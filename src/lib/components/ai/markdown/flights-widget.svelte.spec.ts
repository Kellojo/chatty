import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import FlightsWidget from './flights-widget.svelte';

const now = Date.parse('2026-12-01T10:00:00Z');

function renderFlights(payload: unknown) {
	return render(FlightsWidget, { code: JSON.stringify(payload), isIncomplete: false, now });
}

const flight = (price: string, over: object = {}) => ({
	legs: [{ from: 'Berlin (BER)', to: 'Lisbon (LIS)', depart: '2026-12-18T06:55', ...over }],
	price
});

describe('FlightsWidget', () => {
	it('shows a loading state while the fence is incomplete', async () => {
		const screen = render(FlightsWidget, { code: '{"flights":[', isIncomplete: true });
		await expect.element(screen.getByText('Loading flights…')).toBeInTheDocument();
	});

	it('shows the error state for unusable payloads and an empty state for none', async () => {
		const broken = renderFlights({ flights: [{ price: '€10' }] });
		await expect.element(broken.getByText('Could not render flights')).toBeInTheDocument();
		const empty = renderFlights({ flights: [] });
		await expect.element(empty.getByText('No flights found.')).toBeInTheDocument();
	});

	it('shows one flight with its route, stops and next-day arrival', async () => {
		const screen = renderFlights({
			flights: [
				{
					legs: [
						{
							from: 'Frankfurt (FRA)',
							to: 'Sydney (SYD)',
							depart: '2026-12-10T21:50',
							arrive: '2026-12-12T06:10',
							airline: 'Singapore Airlines',
							flight: 'SQ 325',
							duration: '22h 20m',
							stops: [{ airport: 'Singapore (SIN)', layover: '1h 35m' }]
						}
					],
					cabin: 'Economy'
				}
			]
		});
		await expect
			.element(screen.getByRole('heading', { name: 'Frankfurt → Sydney' }))
			.toBeInTheDocument();
		for (const text of ['Singapore Airlines', 'SQ 325', '22h 20m', '1 stop', 'Economy']) {
			await expect.element(screen.getByText(text, { exact: true })).toBeInTheDocument();
		}
		await expect.element(screen.getByText(/1h 35m\sin\sSIN/)).toBeInTheDocument();
		await expect.element(screen.getByText('(arrives 2 days later)')).toBeInTheDocument();
		// Nothing to compare, sort or book.
		expect(screen.getByText('Cheapest').elements()).toHaveLength(0);
		expect(screen.getByRole('button').elements()).toHaveLength(0);
		expect(screen.getByRole('link').elements()).toHaveLength(0);
	});

	it('labels both directions of a round trip', async () => {
		const screen = renderFlights({
			flights: [
				{
					legs: [
						{ from: 'BER', to: 'LIS', depart: '2026-12-18' },
						{ from: 'LIS', to: 'BER', depart: '2026-12-23' }
					],
					price: '€189'
				}
			]
		});
		await expect.element(screen.getByText('round trip')).toBeInTheDocument();
		await expect.element(screen.getByText(/^Outbound/)).toBeInTheDocument();
		await expect.element(screen.getByText(/^Return/)).toBeInTheDocument();
	});

	it('compares options and reorders them by price', async () => {
		const screen = renderFlights({
			title: 'Before Christmas',
			flights: [
				flight('€189', { duration: '3h 35m', stops: 0 }),
				flight('€164', { duration: '6h 35m', stops: 1 }),
				flight('€172', { duration: '3h 50m', stops: 0 })
			]
		});
		await expect.element(screen.getByText('3 options')).toBeInTheDocument();
		await expect.element(screen.getByText(/^Berlin → Lisbon · /)).toBeInTheDocument();
		const rows = () => screen.getByRole('listitem').elements();
		const prices = () => rows().map((li) => /€\d+/.exec(li.textContent ?? '')?.[0]);
		expect(rows()[1].textContent).toContain('Cheapest');
		expect(rows()[0].textContent).toContain('Fastest');
		expect(prices()).toEqual(['€189', '€164', '€172']);
		const byPrice = screen.getByRole('button', { name: 'Price' });
		await byPrice.click();
		await expect.element(byPrice).toHaveAttribute('aria-pressed', 'true');
		expect(prices()).toEqual(['€164', '€172', '€189']);
		await byPrice.click();
		expect(prices()).toEqual(['€189', '€164', '€172']);
	});

	it('offers a lone sort only when it changes the order', async () => {
		const ordered = renderFlights({ flights: ['€1', '€2', '€3'].map((p) => flight(p)) });
		await expect.element(ordered.getByText('3 options')).toBeInTheDocument();
		expect(ordered.getByRole('button').elements()).toHaveLength(0);
		ordered.unmount();
		const mixed = renderFlights({ flights: ['€2', '€1', '€3'].map((p) => flight(p)) });
		await expect.element(mixed.getByRole('button', { name: 'Price' })).toBeInTheDocument();
	});

	it('asks before opening a booking link', async () => {
		const url = 'https://example.com/book';
		const screen = renderFlights({ flights: [{ ...flight('€189'), url }] });
		const link = screen.getByRole('link', {
			name: /^Book Berlin to Lisbon, 6:55\sAM, €189, opens in a new tab$/
		});
		await expect.element(link).toHaveAttribute('href', url);
		await link.click();
		await expect.element(screen.getByText(url).first()).toBeVisible();
	});

	it('folds a long list', async () => {
		const screen = renderFlights({
			flights: [100, 200, 300, 400, 500, 600].map((p) => flight(`€${p}`))
		});
		expect(screen.getByRole('listitem').elements()).toHaveLength(4);
		await screen.getByRole('button', { name: 'Show all 6' }).click();
		expect(screen.getByRole('listitem').elements()).toHaveLength(6);
	});
});
