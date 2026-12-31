import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { page } from 'vitest/browser';
import '../../../layout.css';
import type { HealthReport, StorageReport } from '$lib/health.js';
import { visibleSettingsSections } from '$lib/settings-sections.js';

const { invalidate } = vi.hoisted(() => ({ invalidate: vi.fn() }));
vi.mock('$app/navigation', () => ({ invalidate }));

const { default: HealthPage } = await import('./+page.svelte');

const MB = 1024 ** 2;
const NOW = Date.UTC(2026, 11, 31, 12);

const health: HealthReport = {
	checkedAt: NOW,
	checks: [
		{ id: 'schema', label: 'Database schema', level: 'ok', detail: 'Up to date, 108 migrations.' },
		{ id: 'disk', label: 'Disk space', level: 'ok', detail: '82.4 GB free of 929.8 GB.' },
		{
			id: 'requests',
			label: 'Model requests',
			level: 'warning',
			detail: '12 of 40 failed in the last 24 hours.',
			href: 'usage/requests'
		}
	],
	database: {
		bytes: 450 * MB,
		walBytes: 4 * MB,
		freeBytes: 1.3 * MB,
		schemaVersion: 108,
		migratedAt: NOW - 86_400_000
	},
	disk: { freeBytes: 82.4 * 1024 * MB, totalBytes: 929.8 * 1024 * MB },
	memory: { usedBytes: 312 * MB, limitBytes: null },
	startedAt: NOW - 100 * 3_600_000,
	system: {
		version: '1.2.3',
		node: '24.1.0',
		sqlite: '3.53.2',
		platform: 'linux x64',
		timeZone: 'Europe/Berlin'
	},
	activity: { replies: 1, agentRuns: 0, modelRequests: 2 },
	contents: [
		{ label: 'Users', count: 4 },
		{ label: 'Messages', count: 22609 }
	],
	problems: [
		{
			id: 1,
			at: NOW - 60_000,
			level: 'error',
			module: 'jobs',
			message: 'Daily jobs failed',
			data: '{"error":"disk I/O error"}'
		}
	],
	integrity: null
};

const storage: StorageReport = {
	measuredAt: Date.now(),
	folders: [
		{ label: 'Workspaces', bytes: 38 * MB, files: 351 },
		{ label: 'Skills', bytes: null, files: 0 }
	],
	tables: [
		{ label: 'Messages', bytes: 407 * MB },
		{ label: 'Search index', bytes: 40 * MB },
		{ label: 'Other', bytes: 2 * MB }
	]
};

const renderPage = (patch: Record<string, unknown> = {}) =>
	render(HealthPage, { data: { health, storage, timeFormat: 'auto', ...patch } as never });

afterEach(() => {
	vi.unstubAllGlobals();
	invalidate.mockReset();
});

describe('Settings → Health', () => {
	it('is listed for admins only', () => {
		const listed = (admin: boolean) =>
			visibleSettingsSections(admin).some((s) => s.href === '/settings/health');
		expect([listed(true), listed(false)]).toEqual([true, false]);
	});

	it('puts what needs attention first', async () => {
		renderPage();
		await expect.element(page.getByText('1 thing needs attention')).toBeVisible();
		await expect.element(page.getByRole('listitem').first()).toHaveTextContent('Model requests');
	});

	it('shows sizes and logged problems', async () => {
		renderPage();
		await expect.element(page.getByText('450.0 MB', { exact: true })).toBeVisible();
		await expect.element(page.getByText('407.0 MB')).toBeVisible();
		await expect.element(page.getByText('Not readable')).toBeVisible();
		await expect.element(page.getByText('Daily jobs failed')).toBeVisible();
	});

	it('shows the rest while storage is still being measured', async () => {
		renderPage({ storage: new Promise(() => {}) });
		await expect.element(page.getByText('Measuring. This can take a few seconds.')).toBeVisible();
		await expect.element(page.getByText("Everyone's, on this server")).toBeVisible();
	});

	it('runs the integrity check and reloads', async () => {
		const fetchMock = vi.fn(async () =>
			Response.json({ checkedAt: Date.now(), ok: true, problems: [] })
		);
		vi.stubGlobal('fetch', fetchMock);
		renderPage();
		await page.getByRole('button', { name: 'Check now' }).click();
		await vi.waitFor(() => expect(invalidate).toHaveBeenCalledWith('settings:health'));
		expect(fetchMock).toHaveBeenCalledWith('/api/settings/health/integrity', { method: 'POST' });
	});
});
