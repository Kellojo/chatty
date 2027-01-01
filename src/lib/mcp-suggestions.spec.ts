import { access } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { mcpServerCreateSchema } from '$lib/server/mcp/serverInput.js';
import {
	FEATURED_MCP_SUGGESTIONS,
	MCP_SUGGESTIONS,
	searchMcpSuggestions,
	suggestionForUrl
} from './mcp-suggestions.js';

const all = MCP_SUGGESTIONS.flatMap((group) => group.items);

describe('MCP suggestions', () => {
	it('can each be added under their own name', () => {
		for (const { id, url, auth } of all) {
			const parsed = mcpServerCreateSchema.parse({
				name: id,
				transport: 'http',
				url,
				auth: auth === 'oauth' ? 'oauth' : 'token'
			});
			expect(parsed).toMatchObject({ name: id, url });
			expect(url).toMatch(/^https:\/\//);
		}
	});

	it('have no duplicates', () => {
		expect(new Set(all.map((s) => s.id)).size).toBe(all.length);
		expect(new Set(all.map((s) => suggestionForUrl(s.url))).size).toBe(all.length);
	});

	it('each ship an icon', async () => {
		const missing: string[] = [];
		for (const { id } of all) {
			await access(`src/lib/assets/mcp/${id}.webp`).catch(() => missing.push(id));
		}
		expect(missing).toEqual([]);
	});

	it('features six', () => {
		expect(FEATURED_MCP_SUGGESTIONS).toHaveLength(6);
	});
});

describe('suggestionForUrl', () => {
	it('ignores a trailing slash and host case', () => {
		expect(suggestionForUrl('https://MCP.Notion.com/mcp/')?.id).toBe('notion');
	});

	it('tells other paths and missing addresses apart', () => {
		expect(suggestionForUrl('https://mcp.notion.com/other')).toBeUndefined();
		expect(suggestionForUrl(null)).toBeUndefined();
	});
});

describe('searchMcpSuggestions', () => {
	it('matches titles and descriptions and drops empty groups', () => {
		const ids = searchMcpSuggestions(' HIK ').flatMap((g) => g.items.map((s) => s.id));
		expect(ids).toEqual(['komoot', 'alltrails']);
		expect(searchMcpSuggestions('hik')).toHaveLength(1);
	});

	it('returns everything without a query', () => {
		expect(searchMcpSuggestions(' ')).toBe(MCP_SUGGESTIONS);
	});
});
