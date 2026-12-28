import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Db } from '../db/index.js';
import type { ResolvedMcpAccess } from '../db/repo/mcp-gateway.js';

const listAllSkills = vi.hoisted(() => vi.fn());
const canSearch = vi.hoisted(() => vi.fn());
vi.mock('../skills/scanner.js', () => ({ listAllSkills }));
vi.mock('../websearch/service.js', () => ({ canSearch }));

const { gatewayInstructions, MAX_INSTRUCTIONS } = await import('./gatewayInstructions.js');

const db = {} as Db;

function access(tools: Record<string, string[] | null>, builtin = 1): ResolvedMcpAccess {
	return {
		servers: Object.keys(tools).map((name) => ({ name, builtin })),
		tools: new Map(Object.entries(tools).map(([name, t]) => [name, t && new Set(t)]))
	} as unknown as ResolvedMcpAccess;
}

const everything = access({
	websearch: null,
	memory: null,
	'chat-search': null,
	agents: null,
	board: null,
	skills: null
});

const skill = (name: string, description = 'Does things', enabled = true) => ({
	name,
	description,
	enabled
});

beforeEach(() => {
	listAllSkills.mockReset().mockResolvedValue([skill('release-notes'), skill('off', 'x', false)]);
	canSearch.mockReset().mockReturnValue(true);
});

describe('gatewayInstructions', () => {
	it('puts the general rule in the first 512 characters', async () => {
		const start = (await gatewayInstructions(db, 'u1', everything)).slice(0, 512);
		expect(start).toContain('use the Chatty one');
		expect(start).toContain('web fetch tools.');
	});

	it('names the tools the key has and the enabled skills', async () => {
		const text = await gatewayInstructions(db, 'u1', everything);
		for (const tool of ['web_search', 'search_memory', 'search_chats', 'create_agent', 'canvas_*'])
			expect(text).toContain(tool);
		expect(text).toContain('load_skill');
		expect(text).toContain('- release-notes: Does things');
		expect(text).not.toContain('- off');
	});

	it('leaves out tools the key lacks, search without a provider and look-alike servers', async () => {
		canSearch.mockReturnValue(false);
		const text = await gatewayInstructions(
			db,
			'u1',
			access({ websearch: null, memory: ['search_memory'] })
		);
		expect(text).toContain('search_memory');
		expect(text).not.toMatch(/remember_preference|web_search|load_skill|canvas_/);
		expect(await gatewayInstructions(db, 'u1', access({ skills: null }, 0))).not.toContain(
			'load_skill'
		);
	});

	it('stays under the limit, listing by name the skills whose description does not fit', async () => {
		listAllSkills.mockResolvedValue(
			Array.from({ length: 20 }, (_, i) => skill(`skill-${i}`, 'long '.repeat(80)))
		);
		const text = await gatewayInstructions(db, 'u1', everything);
		expect(text.length).toBeLessThanOrEqual(MAX_INSTRUCTIONS);
		expect(text).toContain('- skill-0: long');
		expect(text).toMatch(/Also: .*skill-19$/);

		listAllSkills.mockResolvedValue(
			Array.from({ length: 500 }, (_, i) => skill(`a-rather-long-skill-name-${i}`))
		);
		const many = await gatewayInstructions(db, 'u1', everything);
		expect(many.length).toBeLessThanOrEqual(MAX_INSTRUCTIONS);
	});
});
