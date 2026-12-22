import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { page } from 'vitest/browser';
import '../../../layout.css';
import { visibleSettingsSections } from '$lib/settings-sections.js';

const { invalidateAll } = vi.hoisted(() => ({ invalidateAll: vi.fn() }));
vi.mock('$app/state', () => ({
	page: { params: {}, url: new URL('http://localhost/settings/private-data'), data: {} },
	navigating: { to: null },
	updated: { current: false }
}));
vi.mock('$app/navigation', () => ({
	goto: vi.fn(),
	invalidate: vi.fn(),
	invalidateAll,
	afterNavigate: vi.fn(),
	beforeNavigate: vi.fn(),
	onNavigate: vi.fn()
}));

const { default: PrivateDataSettings } = await import('./+page.svelte');

function renderPage(patch: Record<string, unknown> = {}) {
	return render(PrivateDataSettings, {
		data: {
			isAdmin: false,
			privateDataEnabled: true,
			privateByDefault: false,
			trustedProviders: ['LM Studio'],
			chatDetection: {
				enabled: true,
				available: true,
				model: 'laya (LM Studio)',
				timeoutMs: 8000,
				timeoutLimits: { min: 2000, max: 60000 },
				markedChats: 0,
				pausedUntil: null,
				failures: 0,
				lastFailure: null,
				medianLatencyMs: null
			},
			...patch
		} as never
	});
}

afterEach(() => vi.unstubAllGlobals());

describe('Settings → Private data', () => {
	it('saves New chats are private', async () => {
		const fetchMock = vi.fn(async () => new Response('{}', { status: 200 }));
		vi.stubGlobal('fetch', fetchMock);
		renderPage();
		await page.getByRole('switch', { name: 'New chats are private' }).click();
		await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
		const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
		expect(url).toBe('/api/user/settings');
		expect(JSON.parse(String(init.body))).toEqual({ privateByDefault: true });
	});

	it('shows the instance switch to admins only', async () => {
		const user = renderPage();
		await expect.element(page.getByText('New chats are private')).toBeInTheDocument();
		expect(document.body.textContent).not.toContain('Allow private data');
		user.unmount();
		renderPage({ isAdmin: true });
		await expect.element(page.getByText('Allow private data')).toBeInTheDocument();
	});

	it('only shows the instance switch while private data is off', async () => {
		renderPage({ isAdmin: true, privateDataEnabled: false });
		await expect.element(page.getByText('Allow private data')).toBeInTheDocument();
		expect(document.body.textContent).not.toContain('New chats are private');
	});

	it('tells others that private data is off instead of showing a blank page', async () => {
		renderPage({ privateDataEnabled: false });
		await expect.element(page.getByText('Private data is turned off')).toBeInTheDocument();
	});

	it('lets admins turn the chat check off', async () => {
		const fetchMock = vi.fn(async () => new Response('{}', { status: 200 }));
		vi.stubGlobal('fetch', fetchMock);
		renderPage({ isAdmin: true });
		await page.getByRole('switch', { name: 'Detect private data in chats' }).click();
		await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
		const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
		expect(url).toBe('/api/settings/private-data');
		expect(JSON.parse(String(init.body))).toEqual({ detectChats: false });
	});

	it('says the chat check needs a trusted Decisions model, and when it is paused', async () => {
		const base = {
			enabled: true,
			timeoutMs: 8000,
			timeoutLimits: { min: 2000, max: 60000 },
			markedChats: 0,
			failures: 0,
			lastFailure: null,
			medianLatencyMs: null
		};
		const missing = renderPage({
			isAdmin: true,
			chatDetection: { ...base, available: false, pausedUntil: null }
		});
		await expect
			.element(page.getByText(/Needs a Decisions model on a provider trusted/))
			.toBeInTheDocument();
		missing.unmount();
		renderPage({
			isAdmin: true,
			chatDetection: {
				...base,
				available: true,
				pausedUntil: Date.now() + 60_000,
				failures: 3,
				lastFailure: 'timeout'
			}
		});
		await expect.element(page.getByText(/timed out 3 times in a row/)).toBeInTheDocument();
	});

	it('explains to admins how the chat check works, naming the model it runs on', async () => {
		renderPage({ isAdmin: true });
		await page.getByText('How the check works').click();
		const how = page.getByRole('list', { name: 'How the check works' });
		await expect.element(how).toBeInTheDocument();
		await expect.element(how.getByText('laya (LM Studio)')).toBeInTheDocument();
		await expect
			.element(how.getByText(/held\s+back\s+until\s+someone\s+picks\s+a\s+trusted\s+model/))
			.toBeInTheDocument();
		await expect.element(how.getByText(/tool\s+results\s+aren't\s+checked/)).toBeInTheDocument();
	});

	it('tells everyone their public chats are checked, how many it marked, and how to undo it', async () => {
		renderPage({
			chatDetection: {
				enabled: true,
				available: true,
				model: null,
				timeoutMs: 8000,
				timeoutLimits: { min: 2000, max: 60000 },
				markedChats: 3,
				pausedUntil: null,
				failures: 0,
				lastFailure: null,
				medianLatencyMs: null
			}
		});
		await expect
			.element(page.getByText('Public chats are checked for private data'))
			.toBeInTheDocument();
		await expect
			.element(page.getByText(/3 of your chats were\s+made\s+private\s+this\s+way/))
			.toBeInTheDocument();
		await expect.element(page.getByText(/Make public…/)).toBeInTheDocument();
		// The diagram lists it among the ways something becomes private.
		await expect.element(page.getByText('A message or reply looks private')).toBeInTheDocument();
	});

	it('says nothing about checks while they are off', async () => {
		renderPage({
			chatDetection: {
				enabled: false,
				available: true,
				model: null,
				timeoutMs: 8000,
				timeoutLimits: { min: 2000, max: 60000 },
				markedChats: 0,
				pausedUntil: null,
				failures: 0,
				lastFailure: null,
				medianLatencyMs: null
			}
		});
		await expect.element(page.getByText('New chats are private')).toBeInTheDocument();
		expect(document.body.textContent).not.toContain('Public chats are checked');
		expect(document.body.textContent).not.toContain('A message or reply looks private');
	});

	it('is listed for admins always, for others once private data is on', () => {
		const listed = (isAdmin: boolean, on: boolean) =>
			visibleSettingsSections(isAdmin, on).some((s) => s.href === '/settings/private-data');
		expect(listed(true, false)).toBe(true);
		expect(listed(false, false)).toBe(false);
		expect(listed(false, true)).toBe(true);
	});
});
