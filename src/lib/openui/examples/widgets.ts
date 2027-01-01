/**
 * Example programs for the widgets (the app's rich cards), for the review
 * gallery, plus the tool calls the tool-fed ones read with `@Tool("…")`.
 *
 * `widgetToolResults` are UIMessage parts shaped like the AI SDK stores a
 * builtin MCP call (`dynamic-tool`, `output-available`, a CallToolResult with
 * the JSON text part), with outputs in the exact shape the servers in
 * `server/mcp/servers/` return. Render the examples with them as the reply's
 * tool results (`setToolResultsContext({ scope: { parts: widgetToolResults },
 * streaming: false })`); for Links, also as the `sources` context
 * (`indexSources([{ parts: widgetToolResults }])`). `examples.spec.ts` checks
 * every program parses, evaluates and finds its tool results here.
 */

let seq = 0;

/** A builtin MCP tool call, as the AI SDK stores it. `texts`: the result's text parts. */
function mcp(
	toolName: string,
	input: Record<string, unknown>,
	texts: string[],
	structuredContent?: Record<string, unknown>
) {
	seq += 1;
	return {
		type: 'dynamic-tool' as const,
		toolName,
		toolCallId: `gallery-call-${String(seq).padStart(2, '0')}`,
		state: 'output-available' as const,
		input,
		output: {
			content: texts.map((text) => ({ type: 'text' as const, text })),
			isError: false,
			...(structuredContent ? { structuredContent } : {})
		},
		toolMetadata: { clientName: 'ai-sdk-mcp-client', toolName }
	};
}

const json = (value: unknown) => JSON.stringify(value);

/** `search_places` in Lisbon: places as `server/websearch` returns them (Google's shape, no photos). */
const PLACES = [
	{
		name: 'Manteigaria',
		address: 'R. do Loreto 2, 1200-108 Lisboa',
		categories: ['Bakery'],
		rating: '4.7/5 (21034 reviews)',
		price: '€',
		openNow: true,
		summary: 'Tiny counter famous for pastéis de nata straight from the oven.',
		coordinates: [38.7106, -9.1446],
		website: 'https://manteigaria.com'
	},
	{
		name: 'Pastéis de Belém',
		address: 'R. de Belém 84-92, 1300-085 Lisboa',
		categories: ['Bakery', 'Café'],
		rating: '4.5/5 (58210 reviews)',
		price: '€',
		openNow: true,
		summary: 'The original custard tarts since 1837, by the monastery.',
		coordinates: [38.6975, -9.2032],
		website: 'https://pasteisdebelem.pt'
	},
	{
		name: 'Padaria Portuguesa',
		address: 'Praça de Camões 44, 1200-243 Lisboa',
		categories: ['Bakery'],
		rating: '4.1/5 (1820 reviews)',
		price: '€',
		openNow: false,
		coordinates: [38.7105, -9.1434],
		phone: '+351 21 346 0231'
	}
];
const placesText = [
	'Places via Google Maps:',
	...PLACES.map((p, i) => `[${i + 1}] ${JSON.stringify(p)}`)
].join('\n');

/** `get_weather` for Lisbon: the payload `server/mcp/servers/weather.ts` builds from Open-Meteo. */
const WEATHER = {
	location: { name: 'Lisbon', country: 'Portugal', admin1: 'Lisbon', timezone: 'Europe/Lisbon' },
	current: {
		temp: 15.8,
		feels: 14.6,
		humidity: 72,
		precip: 0,
		wind: 16.4,
		windDir: 310,
		code: 2,
		isDay: true
	},
	units: { temp: '°C', wind: 'km/h', precip: 'mm' },
	daily: [
		{
			date: '2026-12-05',
			code: 2,
			tmin: 10.2,
			tmax: 16.9,
			precipSum: 0,
			precipProb: 8,
			windMax: 19.1
		},
		{
			date: '2026-12-06',
			code: 61,
			tmin: 11.4,
			tmax: 15.3,
			precipSum: 6.8,
			precipProb: 80,
			windMax: 28.4
		},
		{
			date: '2026-12-07',
			code: 80,
			tmin: 10.8,
			tmax: 14.9,
			precipSum: 2.1,
			precipProb: 55,
			windMax: 24.0
		},
		{
			date: '2026-12-08',
			code: 3,
			tmin: 9.6,
			tmax: 15.6,
			precipSum: 0.2,
			precipProb: 15,
			windMax: 14.7
		},
		{
			date: '2026-12-09',
			code: 0,
			tmin: 8.9,
			tmax: 16.4,
			precipSum: 0,
			precipProb: 2,
			windMax: 11.2
		}
	]
};

/** The tool calls the tool-fed examples (and the compositions) read, in call order. */
export const widgetToolResults = [
	mcp('get_weather', { location: 'Lisbon', days: 5 }, [json(WEATHER)]),
	mcp('now', { tz: 'Europe/Berlin' }, [
		json({
			iso: '2026-12-05T09:41:12.318+01:00',
			timezone: 'Europe/Berlin',
			human: '2026-12-05 09:41:12 CET',
			clock: { zones: [{ label: 'Berlin', tz: 'Europe/Berlin' }] }
		})
	]),
	mcp(
		'convert',
		{ iso: '2026-12-05T17:00:00', fromTz: 'Europe/Berlin', toTz: 'America/New_York' },
		[
			json({
				iso: '2026-12-05T11:00:00.000-05:00',
				timezone: 'America/New_York',
				human: '2026-12-05 11:00:00 EST',
				clock: {
					at: '2026-12-05T16:00:00.000Z',
					convert: true,
					zones: [
						{ label: 'Berlin', tz: 'Europe/Berlin' },
						{ label: 'New York', tz: 'America/New_York' }
					]
				}
			})
		]
	),
	mcp('calculate', { expression: '15% of 80' }, [
		json({ kind: 'calculate', expression: '15% of 80', result: 12 })
	]),
	// One restless night skews the week, so the mean and median land apart on the strip.
	mcp('statistics', { values: [44, 38, 49, 45, 66, 47, 42] }, [
		json({
			kind: 'statistics',
			count: 7,
			sum: 331,
			mean: 47.2857142857,
			median: 45,
			q1: 43,
			q3: 48,
			min: 38,
			max: 66,
			variance: 69.0612244898,
			stdev: 8.31030832699,
			sample: false,
			values: [38, 42, 44, 45, 47, 49, 66]
		})
	]),
	mcp('convert_units', { value: 10, from: 'km', to: ['mi', 'yd'] }, [
		json({
			kind: 'convert',
			measure: 'length',
			from: { value: 10, unit: 'km', name: 'kilometers' },
			to: [
				{ value: 6.21371192237, unit: 'mi', name: 'miles' },
				{ value: 10936.1329834, unit: 'yd', name: 'yards' }
			]
		})
	]),
	mcp(
		'create_agent',
		{
			name: 'Morning briefing',
			description: 'Weather, calendar and open reminders every weekday at 7:00.',
			systemPrompt:
				'You write a short morning briefing: the weather, today’s calendar and the reminders due today.',
			triggerType: 'schedule',
			triggerConfig: {
				cron: '0 7 * * 1-5',
				instructions: 'Write today’s briefing for Lisbon.'
			}
		},
		[
			json({
				id: 'a-7f3c2e',
				userId: 'u-1',
				name: 'Morning briefing',
				description: 'Weather, calendar and open reminders every weekday at 7:00.',
				systemPrompt:
					'You write a short morning briefing: the weather, today’s calendar and the reminders due today.',
				providerId: 'lmstudio',
				modelId: 'qwen3-30b-a3b',
				skillNames: [],
				toolAllowlist: ['get_weather', 'now', 'search_chats'],
				triggerType: 'schedule',
				triggerConfig: { cron: '0 7 * * 1-5', instructions: 'Write today’s briefing for Lisbon.' },
				maxSteps: null,
				canAsk: 'never',
				codingTarget: null,
				enabled: true,
				private: false,
				lastRunAt: null,
				nextRunAt: 1796540400000,
				createdAt: 1796463000000,
				updatedAt: 1796463000000,
				modelName: 'Qwen3 30B A3B'
			})
		]
	),
	mcp('search_chats', { query: 'lisbon trip' }, [
		json([
			{ id: 'c-41', title: 'Lisbon trip: 4 days in December', updatedAt: 1796458320000 },
			{ id: 'c-38', title: 'Packing list for a rainy city break', updatedAt: 1796406000000 },
			{
				id: 'c-35',
				title: 'Build the trip planner page',
				updatedAt: 1796205900000,
				coding: {
					project: 'ai-chat',
					status: 'running',
					model: 'gpt-5.5',
					branch: 'feat/trip-planner',
					linesAdded: 214,
					linesRemoved: 37
				}
			},
			{ id: 'c-29', title: 'Pastel de nata recipe', updatedAt: 1795894200000 }
		])
	]),
	mcp(
		'create_concept',
		{
			path: 'preferences/diet.md',
			title: 'Diet',
			body: 'Vegetarian since 2024; eats fish occasionally when travelling.'
		},
		[
			'created preferences/diet.md',
			json({
				action: 'created',
				path: 'preferences/diet.md',
				scope: 'user',
				title: 'Diet',
				snippet: 'Vegetarian since 2024; eats fish occasionally when travelling.'
			})
		]
	),
	mcp(
		'update_concept',
		{ path: 'trips/lisbon-2026.md', body: 'Flights booked: arrive 18 Dec 10:35, leave 21 Dec.' },
		[
			'updated trips/lisbon-2026.md',
			json({
				action: 'updated',
				path: 'trips/lisbon-2026.md',
				scope: 'user',
				title: 'Lisbon, December 2026',
				snippet: 'Flights booked: arrive 18 Dec 10:35, leave 21 Dec.'
			})
		]
	),
	mcp(
		'web_search',
		{ query: 'best time to visit lisbon december' },
		[
			[
				'Results for "best time to visit lisbon december" via SearXNG:',
				'[1] Lisbon in December: weather, events and tips — visitlisboa.com\nhttps://www.visitlisboa.com/en/about-lisbon/lisbon-in-december\nMild days around 15 °C, Christmas markets and fewer crowds.',
				'[2] Lisbon - Wikivoyage\nhttps://en.wikivoyage.org/wiki/Lisbon\nTravel guide with neighbourhoods, transport and sights.',
				'[3] Getting around Lisbon by tram — Carris\nhttps://www.carris.pt/en/tram-28\nTram 28 route, tickets and opening hours.'
			].join('\n\n')
		],
		{
			sources: [
				{
					url: 'https://www.visitlisboa.com/en/about-lisbon/lisbon-in-december',
					title: 'Lisbon in December: weather, events and tips',
					site: 'Visit Lisboa',
					description: 'Mild days around 15 °C, Christmas markets and fewer crowds.'
				},
				{
					url: 'https://en.wikivoyage.org/wiki/Lisbon',
					title: 'Lisbon - Wikivoyage',
					site: 'Wikivoyage',
					description: 'Travel guide with neighbourhoods, transport and sights.'
				},
				{
					url: 'https://www.carris.pt/en/tram-28',
					title: 'Getting around Lisbon by tram',
					site: 'Carris',
					description: 'Tram 28 route, tickets and opening hours.'
				}
			]
		}
	),
	mcp('search_places', { query: 'bakery', location: 'lisbon portugal', limit: 3 }, [placesText], {
		places: PLACES
	})
];

export const widgetExamples: { name: string; group: string; program: string; note?: string }[] = [
	{
		name: 'Weather',
		group: 'Widgets',
		program: `root = Col([Text("Mild and mostly dry today; rain moves in tomorrow afternoon."), Weather(@Tool("get_weather"))])`
	},
	{
		name: 'Clock (now)',
		group: 'Widgets',
		program: `root = Col([Clock(@Tool("now"))])`
	},
	{
		name: 'Clock (convert)',
		group: 'Widgets',
		program: `root = Col([Text("5 pm in Berlin is 11 am in New York."), Clock(@Tool("convert"))])`
	},
	{
		name: 'Clock (cities)',
		group: 'Widgets',
		program: `root = Col([Clock({zones: [{label: "Lisbon", tz: "Europe/Lisbon"}, {label: "New York", tz: "America/New_York"}, {label: "Tokyo", tz: "Asia/Tokyo"}, {label: "Sydney", tz: "Australia/Sydney"}]})])`,
		note: 'Inline zones, no tool call needed.'
	},
	{
		name: 'Calc (calculate)',
		group: 'Widgets',
		program: `root = Col([Calc(@Tool("calculate"))])`
	},
	{
		name: 'Calc (statistics)',
		group: 'Widgets',
		program: `root = Col([Text("Your resting heart rate this week:"), Calc(@Tool("statistics"))])`
	},
	{
		name: 'Calc (convert_units)',
		group: 'Widgets',
		program: `root = Col([Calc(@Tool("convert_units"))])`
	},
	{
		name: 'Memory',
		group: 'Widgets',
		program: `root = Col([Text("Noted — I’ll keep that in mind."), Memory()])`,
		note: 'No items: the card shows the reply’s memory writes (create_concept, update_concept).'
	},
	{
		name: 'Memory (inline items)',
		group: 'Widgets',
		program: `root = Col([Memory([{action: "created", path: "people/sam.md", scope: "user", title: "Sam", snippet: "Colleague; climbing on Thursdays; allergic to peanuts."}, {action: "deleted", path: "scratch/old-wifi.md", scope: "user", title: "Old Wi-Fi password"}])])`
	},
	{
		name: 'Agent',
		group: 'Widgets',
		program: `root = Col([Text("Done — your briefing arrives every weekday at 7:00."), Agent(@Tool("create_agent"))])`
	},
	{
		name: 'Chats',
		group: 'Widgets',
		program: `root = Col([Chats(@Tool("search_chats"), "About the Lisbon trip")])`
	},
	{
		name: 'Links',
		group: 'Widgets',
		program: `root = Col([Text("December is mild in Lisbon, around 15 °C, with Christmas markets and fewer crowds [1]. Tram 28 is the classic way through Alfama [3]; Wikivoyage has a good neighbourhood guide [2]."), Links(["https://www.visitlisboa.com/en/about-lisbon/lisbon-in-december", "https://en.wikivoyage.org/wiki/Lisbon", "https://www.carris.pt/en/tram-28"])])`,
		note: 'Titles and sites come from the `sources` context (the web_search result in widgetToolResults); without it the links show their host and path only.'
	},
	{
		name: 'Map',
		group: 'Widgets',
		program: `root = Col([Map([{name: "Fábrica Coffee Roasters", lat: 38.7167, lng: -9.1405, address: "R. das Portas de Santo Antão 136", rating: 4.6, website: "https://fabricacoffeeroasters.com", notes: "Great flat white, opens 8:00"}, {name: "Hello, Kristof", lat: 38.7101, lng: -9.1489, address: "R. do Poço dos Negros 103", rating: 4.7, notes: "Tiny, magazines to browse"}, {name: "Copenhagen Coffee Lab", lat: 38.7139, lng: -9.1534, address: "R. Nova da Piedade 10", rating: 4.5, phone: "+351 21 340 4026"}, {name: "Café A Brasileira", lat: 38.7107, lng: -9.1424, address: "R. Garrett 120", rating: 4.1, notes: "Historic, touristy, go for the bica"}], "Coffee in Lisbon")])`
	},
	{
		name: 'Map (search_places)',
		group: 'Widgets',
		program: `root = Col([Text("Three bakeries for pastéis de nata:"), Map(@Tool("search_places"), "Bakeries in Lisbon")])`,
		note: 'The places come from the search_places result in widgetToolResults (its structuredContent).'
	},
	{
		name: 'Map (route)',
		group: 'Widgets',
		program: `root = Col([Map([{name: "Miradouro da Senhora do Monte", lat: 38.7192, lng: -9.1326, notes: "Start early, best view"}, {name: "Castelo de São Jorge", lat: 38.7139, lng: -9.1335, notes: "Allow 1.5 h"}, {name: "Sé de Lisboa", lat: 38.7097, lng: -9.1331}, {name: "Praça do Comércio", lat: 38.7075, lng: -9.1364, notes: "Lunch by the river"}], "Alfama walk", true)])`
	},
	{
		name: 'Events',
		group: 'Widgets',
		program: `root = Col([Events([{title: "Fado night at Clube de Fado", start: "2026-12-18T21:00", venue: "Clube de Fado", city: "Lisbon", price: "€25", status: "few", url: "https://clube-de-fado.com"}, {title: "Wonderland Lisboa Christmas market", start: "2026-12-19", end: "2026-12-19", venue: "Parque Eduardo VII", city: "Lisbon", status: "free"}, {title: "Gulbenkian Orchestra: Messiah", start: "2026-12-20T19:00", end: "2026-12-20T21:30", venue: "Grande Auditório Gulbenkian", city: "Lisbon", price: "€18–45", status: "soldout"}, {title: "Rooftop New Year’s party", start: "2026-12-31T22:00", venue: "Park Bar", city: "Lisbon", price: "€40", status: "postponed", notes: "Moved to Jan 2 because of the storm warning"}], "Lisbon picks")])`
	},
	{
		name: 'Events (calendar)',
		group: 'Widgets',
		program: `root = Col([Events([{title: "Stand-up", start: "2026-12-07T09:30", end: "2026-12-07T09:45", calendar: "Work", color: "#3b82f6"}, {title: "Dentist", start: "2026-12-07T14:00", end: "2026-12-07T14:45", venue: "Dr. Weber", calendar: "Personal", color: "#22c55e"}, {title: "Design review", start: "2026-12-08T11:00", end: "2026-12-08T12:00", calendar: "Work", color: "#3b82f6", notes: "Bring the trip planner mock-ups"}, {title: "Mum’s birthday", start: "2026-12-09", calendar: "Family", color: "#f97316"}], "Next few days")])`
	},
	{
		name: 'Email (draft)',
		group: 'Widgets',
		program: `root = Col([Email([{draft: true, to: ["Marta Costa <marta.costa@example.com>"], subject: "Heating in flat 3B", body: "Hi Marta,\\n\\nThe heating in 3B has been off since Sunday evening and the flat is down to 15 °C. Could someone take a look this week? I’m home after 17:00 on [days], or I can leave a key with the concierge.\\n\\nThanks,\\nSam"}])])`
	},
	{
		name: 'Email (inbox)',
		group: 'Widgets',
		program: `root = Col([Email([{from: "TAP Air Portugal <noreply@flytap.com>", subject: "Your booking is confirmed: Berlin → Lisbon, 18 Dec", body: "Booking reference K7XQ2M. Flight TP 543 departs BER 06:55, arrives LIS 09:30. Check-in opens 36 hours before departure.", date: "2026-12-07T08:12", unread: true, attachments: ["e-ticket-K7XQ2M.pdf"]}, {from: "Marta Costa <marta.costa@example.com>", subject: "Re: Heating in flat 3B", body: "Hi Sam, the technician can come Thursday between 9 and 12. Does that work?", date: "2026-12-07T07:40", unread: true, starred: true}, {from: "Jonas Weber <jonas@studio-weber.de>", subject: "Design review moved to Tuesday", body: "Same time, same room. I’ve added the trip planner mock-ups to the agenda.", date: "2026-12-06T16:05"}, {from: "Stadtwerke Berlin <rechnung@stadtwerke.example>", subject: "Your November electricity bill", body: "Amount due: €64.20, collected on 15 Dec.", date: "2026-12-04T10:30", attachments: ["Rechnung-2026-11.pdf"]}, {from: "Ana Ribeiro <ana.ribeiro@example.com>", subject: "Photos from the weekend", body: "Finally sorted them, here are my favourites!", date: "2026-11-29T21:14", attachments: ["IMG_2041.jpg", "IMG_2047.jpg", "IMG_2052.jpg"]}], "Inbox")])`
	},
	{
		name: 'Email (two tones)',
		group: 'Widgets',
		program: `root = Col([Text("Two ways to decline the offer; pick the one that fits:"), Grid([formal, warm], 2)])
formal = Email([{draft: true, to: ["Dr. Petra Lang <p.lang@example.com>"], subject: "Senior Designer offer", body: "Dear Dr. Lang,\\n\\nThank you for the offer and for the time your team spent with me. After careful thought I have decided to decline, as I’ve accepted a role closer to my current projects.\\n\\nI hope our paths cross again.\\n\\nKind regards,\\nSam"}], "Formal")
warm = Email([{draft: true, to: ["Petra Lang <p.lang@example.com>"], subject: "Thank you, and a hard no", body: "Hi Petra,\\n\\nThanks so much for the offer, I really enjoyed meeting the team. It was a tough call, but I’m going to stay closer to the projects I’m on now.\\n\\nLet’s keep in touch!\\n\\nSam"}], "Warmer")`
	},
	{
		name: 'Email (read a message)',
		group: 'Widgets',
		program: `root = Col([Text("Marta says the technician can come on Thursday morning; she needs a yes by Wednesday."), Email([{from: "Marta Costa <marta.costa@example.com>", to: ["Sam Fischer <sam@example.com>"], subject: "Re: Heating in flat 3B", date: "2026-12-07T07:40", starred: true, body: "Hi Sam,\\n\\nSorry about the cold flat! The technician can come on Thursday between 9 and 12. If that doesn’t work, the next free slot is Monday.\\n\\nPlease let me know by Wednesday so I can confirm with them.\\n\\nBest,\\nMarta", attachments: ["service-order-3B.pdf"]}])])`
	},
	{
		name: 'Email (drafts to review)',
		group: 'Widgets',
		program: `root = Col([Email([{draft: true, to: ["Ines Duarte <ines@lumen.example>"], subject: "Great meeting you at Web Summit", body: "Hi Ines,\\n\\nGreat chatting about offline-first apps on Wednesday. Here’s the sync library I mentioned: [link].\\n\\nSam"}, {draft: true, to: ["Tom Becker <tom.becker@example.com>"], subject: "Following up on the workshop", body: "Hi Tom,\\n\\nThanks again for the accessibility workshop. Would your team be open to a review of our booking flow in January?\\n\\nSam"}, {draft: true, to: ["Yuki Sato <yuki@example.jp>"], subject: "Slides from my talk", body: "Hi Yuki,\\n\\nAs promised, the slides are attached. The part on colour tokens starts at slide 14.\\n\\nSam", attachments: ["design-tokens-talk.pdf"]}], "Follow-ups")])`
	},
	{
		name: 'Flights (compare)',
		group: 'Widgets',
		note: 'One leg each, so one price per flight. What an option leaves out (here a duration, a booking link) is not shown.',
		program: `root = Col([Flights([direct, viaFrankfurt, evening], "Berlin to Lisbon")])
direct = {legs: [{from: "Berlin (BER)", to: "Lisbon (LIS)", depart: "2026-12-18T06:55", arrive: "2026-12-18T09:30", airline: "TAP Air Portugal", flight: "TP 543", duration: "3h 35m", stops: 0}], price: "€189", cabin: "Economy", bags: "Carry-on only", url: "https://www.flytap.com"}
viaFrankfurt = {legs: [{from: "Berlin (BER)", to: "Lisbon (LIS)", depart: "2026-12-18T09:45", arrive: "2026-12-18T15:20", airline: "Lufthansa", flight: "LH 177, LH 1168", duration: "6h 35m", stops: [{airport: "Frankfurt (FRA)", layover: "2h 5m"}]}], price: "€164", cabin: "Economy", bags: "1 × 23 kg", url: "https://www.lufthansa.com"}
evening = {legs: [{from: "Berlin (BER)", to: "Lisbon (LIS)", depart: "2026-12-18T19:10", arrive: "2026-12-18T22:00", airline: "easyJet", stops: 0}], price: "€172", notes: "Seat selection costs extra"}`
	},
	{
		name: 'Flights (round trip)',
		group: 'Widgets',
		note: 'Two legs under one price: outbound and return.',
		program: `root = Col([Flights([iberia, united])])
iberia = {legs: [{from: "Berlin (BER)", to: "New York (JFK)", depart: "2027-03-05T10:20", arrive: "2027-03-05T18:05", airline: "Iberia", flight: "IB 1804, IB 347", duration: "13h 45m", stops: [{airport: "Madrid (MAD)", layover: "2h 20m"}]}, {from: "New York (JFK)", to: "Berlin (BER)", depart: "2027-03-14T17:50", arrive: "2027-03-15T11:55", airline: "Iberia", flight: "IB 348, IB 1803", duration: "13h 5m", stops: [{airport: "Madrid (MAD)", layover: "2h 30m"}]}], price: "€478", cabin: "Economy", bags: "1 × 23 kg", url: "https://www.iberia.com"}
united = {legs: [{from: "Berlin (BER)", to: "New York (EWR)", depart: "2027-03-05T09:15", arrive: "2027-03-05T12:35", airline: "United", flight: "UA 963", duration: "9h 20m", stops: 0}, {from: "New York (EWR)", to: "Berlin (BER)", depart: "2027-03-14T18:20", arrive: "2027-03-15T07:40", airline: "United", flight: "UA 962", duration: "8h 20m", stops: 0}], price: "€612", cabin: "Economy", url: "https://www.united.com"}`
	},
	{
		name: 'Flights (one flight)',
		group: 'Widgets',
		program: `root = Col([Flights([{legs: [{from: "Frankfurt (FRA)", to: "Sydney (SYD)", depart: "2027-02-10T21:50", arrive: "2027-02-12T06:10", airline: "Singapore Airlines", flight: "SQ 325, SQ 231", duration: "22h 20m", stops: [{airport: "Singapore (SIN)", layover: "1h 35m"}]}], cabin: "Premium Economy", bags: "2 × 23 kg", notes: "Booking reference K7XQ2M"}], "Your flight to Sydney")])`
	},
	{
		name: 'Flights (destinations)',
		group: 'Widgets',
		note: 'Options that go to different places say where; only known facts are given.',
		program: `root = Col([Flights([{legs: [{from: "Berlin (BER)", to: "Porto (OPO)", depart: "2027-04-16", stops: 0}], price: "€58"}, {legs: [{from: "Berlin (BER)", to: "Naples (NAP)", depart: "2027-04-16", stops: 0}], price: "€74"}, {legs: [{from: "Berlin (BER)", to: "Athens (ATH)", depart: "2027-04-17", stops: 1}], price: "€96"}], "Weekends under €100")])`
	},
	{
		name: 'Todos',
		group: 'Widgets',
		program: `root = Col([Todos([{title: "Book airport transfer", due: "2026-12-10", priority: "high", flagged: true, list: "Lisbon trip", color: "#f97316"}, {title: "Renew passport photos", due: "2026-12-06T12:00", priority: "medium", list: "Errands"}, {title: "Buy a travel adapter", list: "Lisbon trip", color: "#f97316"}, {title: "Send Christmas cards", due: "2026-12-15", priority: "low", notes: "Addresses are in the shared note", list: "Home"}, {title: "Pay the electricity bill", done: true, list: "Home"}], "Reminders")])`
	},
	{
		name: 'Mealplan',
		group: 'Widgets',
		program: `root = Col([Mealplan([{date: "2026-12-07", slot: "Breakfast", name: "Overnight oats with berries", servings: 2, calories: 380, minutes: 5}, {date: "2026-12-07", slot: "Dinner", name: "Lemon chickpea pasta", servings: 2, calories: 610, minutes: 25}, {date: "2026-12-08", slot: "Lunch", name: "Lentil soup", servings: 4, calories: 420, minutes: 40}, {date: "2026-12-08", slot: "Dinner", name: "Miso aubergine with rice", servings: 2, calories: 560, minutes: 35}, {date: "2026-12-09", slot: "Dinner", name: "Mushroom risotto", servings: 3, calories: 640, minutes: 45}, {date: "2026-12-09", slot: "Snack", name: "Hummus and carrots", calories: 180}], "2026-12-07", "2026-12-09", "Mon–Wed meals")])`
	},
	{
		name: 'File',
		group: 'Widgets',
		program: `root = Col([Text("I put the budget in a spreadsheet:"), File("lisbon-budget.csv", "exports/lisbon-budget.csv")])`,
		note: 'Downloads from the conversation’s workspace: in the gallery there is no such file.'
	},
	{
		name: 'File (several)',
		group: 'Widgets',
		program: `root = Col([Text("The trip papers:"), File("itinerary.md", "itinerary.md"), File("lisbon-budget.csv", "exports/lisbon-budget.csv"), File("boarding-pass.pdf", "downloads/boarding-pass.pdf")])`,
		note: 'Files that follow each other sit side by side.'
	}
];
