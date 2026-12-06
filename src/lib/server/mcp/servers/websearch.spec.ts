import { describe, expect, it, vi } from 'vitest';
import type { Place } from '../../websearch/providers.js';

vi.resetModules();
process.env.DATABASE_PATH = ':memory:';
process.env.APP_SECRET = 'test-secret-test-secret';

const PLACES: Place[] = [
	{
		name: 'Fábrica Coffee Roasters',
		address: 'R. das Portas de Santo Antão 136',
		rating: '4.6/5 (812 reviews)',
		coordinates: [38.7167, -9.1405],
		website: 'https://fabricacoffeeroasters.com',
		summary: 'Roastery café',
		photos: [{ url: '/api/maps/photo/abc', author: 'Ana' }],
		reviews: [{ author: 'Rui', rating: 5, text: 'Great flat white' }]
	},
	{ name: 'Hello, Kristof', coordinates: [38.7101, -9.1489] }
];

vi.mock('../../websearch/service.js', async (importOriginal) => ({
	...(await importOriginal<typeof import('../../websearch/service.js')>()),
	canSearch: () => true,
	placeProviders: () => ['google'],
	searchPlaces: async () => ({ provider: 'google', places: PLACES, errors: [] }),
	webSearch: async () => ({
		mode: 'fallback',
		providers: [{ id: 'brave', status: 'ok', backup: false }],
		results: [
			{
				card: {
					url: 'https://news.example/story',
					title: 'Story',
					image: 'https://imgs.news.example/thumb.jpg'
				},
				via: ['brave']
			},
			{ card: { url: 'https://plain.example/', title: 'Plain' }, via: ['brave'] }
		]
	})
}));

const { createWebsearchServer } = await import('./websearch.js');
const { getDb } = await import('../../db/index.js');
const { isToolImage } = await import('../../db/repo/tool-images.js');
const { InMemoryTransport } = await import('@modelcontextprotocol/sdk/inMemory.js');
const { createMCPClient } = await import('@ai-sdk/mcp');
const { toolOutputData } = await import('$lib/openui/tool-results.js');
const { toMapMarkers } = await import('$lib/openui/map-markers.js');

type ToolLike = {
	description?: string;
	execute: (input: unknown, opts: unknown) => Promise<unknown>;
};

async function withPlacesTool<T>(run: (tool: ToolLike) => Promise<T>): Promise<T> {
	const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
	const server = createWebsearchServer();
	await server.connect(serverTransport);
	const client = await createMCPClient({ transport: clientTransport, maxRetries: 0 });
	try {
		const tools = await client.tools();
		return await run(tools.search_places as unknown as ToolLike);
	} finally {
		await client.close();
		await server.close();
	}
}

describe('search_places', () => {
	it('advertises the Map card', async () => {
		const description = await withPlacesTool(async (tool) => tool.description ?? '');
		expect(description).toContain('Map(@Tool("search_places"))');
		expect(description).not.toContain('verbatim');
	});

	it('gives the model text and the chat the places as structuredContent', async () => {
		const res = (await withPlacesTool((tool) =>
			tool.execute({ query: 'coffee', location: 'lisbon portugal' }, { toolCallId: 't1' })
		)) as { content: { text: string }[]; structuredContent: unknown };
		expect(res.content[0].text).toMatch(/^Places via Google Maps:\n\[1\] \{/);
		expect(res.structuredContent).toEqual({ places: PLACES });

		// The text isn't JSON, so @Tool("search_places") resolves to the structured places…
		const data = toolOutputData(res);
		expect(data).toEqual({ places: PLACES });
		// …which a Map turns into markers.
		expect(toMapMarkers(data)).toEqual([
			{
				name: 'Fábrica Coffee Roasters',
				address: 'R. das Portas de Santo Antão 136',
				rating: 4.6,
				reviewCount: 812,
				lat: 38.7167,
				lng: -9.1405,
				website: 'https://fabricacoffeeroasters.com',
				summary: 'Roastery café',
				photos: [{ url: '/api/maps/photo/abc', author: 'Ana' }],
				reviews: [{ author: 'Rui', rating: 5, text: 'Great flat white' }]
			},
			{ name: 'Hello, Kristof', lat: 38.7101, lng: -9.1489 }
		]);
	});
});

describe('web_search', () => {
	it("records the results' thumbnails for the user's /api/image", async () => {
		const db = getDb();
		db.prepare(
			'INSERT INTO "user" (id, name, email, emailVerified, createdAt, updatedAt, role) VALUES (?, ?, ?, 0, 0, 0, \'user\')'
		).run('u1', 'u1', 'u1@example.com');
		const ctx = { userId: 'u1', role: 'user', workspaceDir: null, documentsDir: '' };
		const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
		const server = createWebsearchServer(ctx);
		await server.connect(serverTransport);
		const client = await createMCPClient({ transport: clientTransport, maxRetries: 0 });
		try {
			const tools = await client.tools();
			const tool = tools.web_search as unknown as ToolLike;
			await tool.execute({ query: 'story' }, { toolCallId: 't1' });
		} finally {
			await client.close();
			await server.close();
		}
		expect(isToolImage(db, 'u1', 'https://imgs.news.example/thumb.jpg')).toBe(true);
		expect(isToolImage(db, 'u1', 'https://imgs.news.example/other.jpg')).toBe(false);
	});
});
