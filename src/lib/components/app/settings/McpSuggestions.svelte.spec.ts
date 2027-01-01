import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { page } from 'vitest/browser';
import { MCP_SUGGESTION_COUNT } from '$lib/mcp-suggestions.js';
import type { McpServerInfo } from '$lib/types.js';
import '../../../../routes/layout.css';

const { invalidateAll } = vi.hoisted(() => ({ invalidateAll: vi.fn() }));
vi.mock('$app/navigation', () => ({
	goto: vi.fn(),
	invalidate: vi.fn(),
	invalidateAll,
	afterNavigate: vi.fn(),
	beforeNavigate: vi.fn(),
	onNavigate: vi.fn()
}));

const { default: McpSuggestions } = await import('./McpSuggestions.svelte');

const server = (name: string, url: string) => ({ id: name, name, url }) as McpServerInfo;
const fetchMock = vi.fn<typeof fetch>();
const sentBody = (call: number) => JSON.parse(String(fetchMock.mock.calls[call][1]?.body));

beforeEach(() => vi.stubGlobal('fetch', fetchMock));
afterEach(() => {
	vi.unstubAllGlobals();
	fetchMock.mockReset();
	invalidateAll.mockReset();
});

function setup(props: { query?: string; isAdmin?: boolean; servers?: McpServerInfo[] } = {}) {
	const onAdded = vi.fn(async () => {});
	render(McpSuggestions, { servers: [], query: '', isAdmin: false, onAdded, ...props });
	return onAdded;
}

describe('McpSuggestions', () => {
	it('shows a few at first and all on request', async () => {
		setup();
		expect(page.getByRole('listitem').elements()).toHaveLength(6);
		await page.getByRole('button', { name: `Show all ${MCP_SUGGESTION_COUNT}` }).click();
		expect(page.getByRole('listitem').elements()).toHaveLength(MCP_SUGGESTION_COUNT);
	});

	it('loads the bundled icons', async () => {
		setup();
		const icon = document.querySelector<HTMLImageElement>('li img')!;
		await vi.waitFor(() => expect(icon.naturalWidth).toBe(64));
	});

	it('says which services need an account', async () => {
		setup();
		const row = (title: string) => page.getByRole('listitem').filter({ hasText: title });
		await expect.element(row('Notion').getByText('Account', { exact: true })).toBeVisible();
		expect(row('Kiwi.com').getByText('Account', { exact: true }).elements()).toHaveLength(0);
	});

	it('searches the whole list', async () => {
		setup({ query: 'hik' });
		await expect.element(page.getByText('komoot')).toBeVisible();
		expect(page.getByRole('listitem').elements()).toHaveLength(2);
	});

	it('marks servers that are already added, by address', async () => {
		setup({ servers: [server('my-notes', 'https://mcp.notion.com/mcp')] });
		await expect.element(page.getByText('Added')).toBeVisible();
		expect(page.getByRole('button', { name: 'Add Notion' }).elements()).toHaveLength(0);
	});

	it('adds a server without an account and hands it back', async () => {
		const added = server('kiwi', 'https://mcp.kiwi.com/');
		fetchMock.mockResolvedValue(Response.json({ server: added }, { status: 201 }));
		const onAdded = setup();
		await page.getByRole('button', { name: 'Add Kiwi.com' }).click();
		await page.getByRole('button', { name: 'Add', exact: true }).click();
		await vi.waitFor(() => expect(onAdded).toHaveBeenCalledWith(added));
		expect(sentBody(0)).toEqual({
			name: 'kiwi',
			transport: 'http',
			url: 'https://mcp.kiwi.com/',
			auth: 'token'
		});
	});

	it('lets admins choose who gets it, only themselves by default', async () => {
		fetchMock.mockResolvedValue(Response.json({ server: server('kiwi', '') }, { status: 201 }));
		setup({ isAdmin: true });
		await page.getByRole('button', { name: 'Add Kiwi.com' }).click();
		await expect.element(page.getByText('Who can use it')).toBeVisible();
		await page.getByRole('button', { name: 'Add', exact: true }).click();
		await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
		expect(sentBody(0)).toMatchObject({ personal: true });
	});

	it('starts the sign-in of a service that needs an account', async () => {
		fetchMock
			.mockResolvedValueOnce(Response.json({ server: server('notion', '') }, { status: 201 }))
			.mockResolvedValueOnce(Response.json({ connected: true }));
		const onAdded = setup();
		await page.getByRole('button', { name: 'Add Notion' }).click();
		await page.getByRole('button', { name: 'Add and sign in' }).click();
		await vi.waitFor(() => expect(invalidateAll).toHaveBeenCalled());
		expect(sentBody(0)).toMatchObject({ name: 'notion', auth: 'oauth' });
		expect(fetchMock.mock.calls[1][0]).toBe('/api/mcp-servers/notion/oauth');
		expect(onAdded).not.toHaveBeenCalled();
	});
});
