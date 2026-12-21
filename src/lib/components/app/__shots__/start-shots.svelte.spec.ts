import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { page as browserPage } from 'vitest/browser';
import { setMode } from 'mode-watcher';
import '../../../../routes/layout.css';
import { CODING_OPTIONS_KEY } from '$lib/offline-cache.js';

vi.mock('$app/navigation', () => ({
	goto: vi.fn(),
	invalidate: vi.fn(),
	invalidateAll: vi.fn(),
	afterNavigate: vi.fn(),
	beforeNavigate: vi.fn(),
	onNavigate: vi.fn()
}));
vi.mock('$app/state', () => ({
	page: {
		params: {},
		url: new URL('http://localhost/'),
		data: {}
	},
	navigating: { to: null },
	updated: { current: false }
}));
vi.mock('$app/paths', () => ({ resolve: (p: string) => p, base: '', assets: '' }));

const { default: Harness } = await import('./StartHarness.svelte');
const { default: VoiceHarness } = await import('./VoiceHarness.svelte');

const SHOTS = import.meta.env.VITE_START_SHOTS as string | undefined;
const ROUND = (import.meta.env.VITE_START_ROUND as string | undefined) ?? 'r1';

const CODING_OPTIONS = {
	projects: [
		{
			id: 'p1',
			title: 'ai-chat',
			defaultBranch: 'main',
			isGitRepo: true,
			defaultModel: null,
			defaultAutonomy: null,
			defaultWorkspaceMode: null
		}
	],
	models: [
		{
			providerInstanceId: 'claudeAgent',
			provider: 'claudeAgent',
			providerLabel: 'Claude',
			model: 'claude-opus-5-5',
			label: 'Claude Opus 5.5',
			favorite: true
		}
	],
	defaultModel: null,
	defaultAutonomy: 'auto-edits',
	defaultWorkspaceMode: 'worktree'
};
const BRANCHES = {
	isRepo: true,
	branches: [{ name: 'main', isDefault: true, current: true }]
};

function pageData(startMode: 'chat' | 'coding') {
	return {
		user: { id: 'u1', name: 'Dan', email: 'dan@example.com', role: 'admin' },
		settings: { privateByDefault: false },
		privateData: { enabled: true, available: true, sttTrusted: true, ttsTrusted: true },
		modelCatalog: {
			version: 'v1',
			count: 1,
			groups: [
				{
					provider: {
						id: 'local',
						name: 'Local',
						type: 'openai-compatible',
						baseUrl: 'http://localhost:8080/v1',
						allowPrivate: true
					},
					models: [
						{
							providerId: 'local',
							modelId: 'code-medium-local',
							displayName: 'code-medium-local',
							capabilities: []
						}
					]
				}
			]
		},
		mappings: [],
		defaultModel: { providerId: 'local', modelId: 'code-medium-local' },
		sttModel: { providerId: 'local', modelId: 'whisper' },
		serverTts: true,
		suggestions: ['Help me plan my week', 'Summarize an article', 'Draft an email'],
		codingSuggestions: [],
		personas: [],
		codingEnvironments: [
			{
				id: 'env-1',
				name: 'workstation',
				baseUrl: 'http://workstation:3773',
				enabled: true,
				status: 'ok',
				serverVersion: '1.0.0',
				environmentLabel: null,
				lastError: null,
				lastCheckedAt: null,
				lastSyncedAt: null,
				createdAt: 0
			}
		],
		startMode
	};
}

afterEach(() => {
	document.documentElement.classList.remove('dark');
	setMode('light');
	vi.unstubAllGlobals();
	localStorage.removeItem(CODING_OPTIONS_KEY);
});

type Shot = {
	name: string;
	mode: 'chat' | 'coding';
	width?: number;
	dark?: boolean;
	typed?: string;
};

const STATES: Shot[] = [
	{ name: 'chat-light', mode: 'chat' },
	{ name: 'chat-dark', mode: 'chat', dark: true },
	{ name: 'chat-mobile', mode: 'chat', width: 390 },
	{ name: 'chat-typed', mode: 'chat', typed: 'Plan a three day trip to Lisbon' },
	{ name: 'code-light', mode: 'coding' },
	{ name: 'code-dark', mode: 'coding', dark: true },
	{ name: 'code-mobile', mode: 'coding', width: 390 }
];

describe.skipIf(!SHOTS)('Start page screenshots', () => {
	for (const s of STATES) {
		it(s.name, async () => {
			const width = s.width ?? 1000;
			const height = s.width ? 760 : 700;
			vi.stubGlobal(
				'fetch',
				vi.fn(async (input: RequestInfo | URL) => {
					const url = String(input);
					if (url.startsWith('/api/coding/options')) return Response.json(CODING_OPTIONS);
					if (url.startsWith('/api/coding/branches')) return Response.json(BRANCHES);
					return Response.json({}, { status: 404 });
				})
			);
			if (s.dark) {
				document.documentElement.classList.add('dark');
				setMode('dark');
			}
			document.body.style.margin = '0';
			document.body.style.background = 'var(--background)';
			const frame = window.frameElement as HTMLElement | null;
			const host = frame?.parentElement;
			if (host) {
				host.style.transform = 'none';
				host.setAttribute('data-scale', '1');
			}
			if (frame) {
				frame.style.cssText = `position:fixed;top:0;left:0;z-index:2147483647;width:${width}px;height:${height}px;border:0;`;
			}
			await browserPage.viewport(width, height);
			const screen = render(Harness, { data: pageData(s.mode) });
			const region = screen.getByRole('region', { name: 'New chat' });
			await expect.element(region).toBeVisible();
			if (s.mode === 'chat') {
				await expect.element(screen.getByText('What can I help you with?')).toBeVisible();
				if (!s.typed) {
					await expect
						.element(screen.getByRole('button', { name: 'Start voice mode' }))
						.toBeVisible();
				}
			} else {
				await expect.element(screen.getByText('What are we working on?')).toBeVisible();
				await expect.poll(() => document.body.textContent ?? '').toContain('ai-chat');
			}
			if (s.typed) {
				await screen.getByRole('textbox').fill(s.typed);
				await expect.element(screen.getByRole('button', { name: 'Send' })).toBeVisible();
			}
			await new Promise((r) => setTimeout(r, 600));
			await browserPage.screenshot({
				path: `${SHOTS}/${ROUND}-${s.name}.png`,
				scale: 'css',
				element: screen.container.querySelector('[data-shot-shell]') as HTMLElement
			});
		});
	}
});

describe.skipIf(!SHOTS)('Voice controls screenshots', () => {
	for (const s of [
		{ name: 'voice-light', dark: false, width: 720 },
		{ name: 'voice-dark', dark: true, width: 720 },
		{ name: 'voice-mobile', dark: true, width: 390 }
	]) {
		it(s.name, async () => {
			if (s.dark) {
				document.documentElement.classList.add('dark');
				setMode('dark');
			}
			document.body.style.margin = '0';
			document.body.style.background = 'var(--background)';
			const frame = window.frameElement as HTMLElement | null;
			const host = frame?.parentElement;
			if (host) {
				host.style.transform = 'none';
				host.setAttribute('data-scale', '1');
			}
			if (frame) {
				frame.style.cssText = `position:fixed;top:0;left:0;z-index:2147483647;width:${s.width}px;height:760px;border:0;`;
			}
			await browserPage.viewport(s.width, 760);
			const screen = render(VoiceHarness);
			await expect.element(screen.getByRole('group', { name: 'Voice mode' }).first()).toBeVisible();
			await new Promise((r) => setTimeout(r, 600));
			await browserPage.screenshot({
				path: `${SHOTS}/${ROUND}-${s.name}.png`,
				scale: 'css',
				element: screen.container.querySelector('[data-shot-shell]') as HTMLElement
			});
		});
	}
});
