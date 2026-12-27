import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { page as browserPage } from 'vitest/browser';
import { setMode } from 'mode-watcher';
import '../../../../routes/layout.css';
import { toast } from 'svelte-sonner';
import Toaster from '$lib/components/ui/sonner/sonner.svelte';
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
// The phone layout's tightest case: two environments and full access, for each kind of project.
const LAST_TASK_KEY = 'chatty.codingTask.last';
const base = CODING_OPTIONS.projects[0];
const PHONE_OPTIONS = {
	...CODING_OPTIONS,
	defaultAutonomy: 'full-access',
	models: [
		{
			...CODING_OPTIONS.models[0],
			effort: { id: 'effort', levels: [{ value: 'medium', label: 'Medium' }], default: 'medium' }
		}
	],
	projects: [
		base,
		{ ...base, id: 'plain', title: 'meeting-notes', isGitRepo: false },
		{ ...base, id: 'scratch', title: 'No project', isGitRepo: false, scratch: true }
	]
};
const BRANCHES = {
	isRepo: true,
	branches: [{ name: 'main', isDefault: true, current: true }]
};

function pageData(startMode: 'chat' | 'coding', twoEnvs = false) {
	const data = {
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
		codingSuggestions: [] as string[],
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
	if (twoEnvs) {
		data.codingSuggestions = ['Explain the codebase', 'Fix failing tests', 'Find and fix a bug'];
		const [env] = data.codingEnvironments;
		data.codingEnvironments = [
			{ ...env, name: 'Chatty T3' },
			{ ...env, id: 'env-2', name: 'build-server' }
		];
	}
	return data;
}

afterEach(() => {
	document.documentElement.classList.remove('dark');
	setMode('light');
	vi.unstubAllGlobals();
	localStorage.removeItem(CODING_OPTIONS_KEY);
	localStorage.removeItem(LAST_TASK_KEY);
	toast.dismiss();
});

type Shot = {
	name: string;
	mode: 'chat' | 'coding';
	width?: number;
	height?: number;
	dark?: boolean;
	typed?: string;
	/** Two environments and full access, with this project selected. */
	project?: 'p1' | 'plain' | 'scratch';
	/** Never answers the options request. */
	loading?: boolean;
	toast?: string;
};

const STATES: Shot[] = [
	{ name: 'chat-light', mode: 'chat' },
	{ name: 'chat-dark', mode: 'chat', dark: true },
	{ name: 'chat-mobile', mode: 'chat', width: 390 },
	{ name: 'chat-typed', mode: 'chat', typed: 'Plan a three day trip to Lisbon' },
	{ name: 'code-light', mode: 'coding' },
	{ name: 'code-dark', mode: 'coding', dark: true },
	{ name: 'code-mobile', mode: 'coding', width: 390 },
	{ name: 'phone-no-project', mode: 'coding', width: 390, project: 'scratch' },
	{ name: 'phone-no-project-dark', mode: 'coding', width: 390, project: 'scratch', dark: true },
	{
		name: 'phone-no-project-toast',
		mode: 'coding',
		width: 390,
		project: 'scratch',
		toast: 'Task deleted'
	},
	{ name: 'phone-no-git', mode: 'coding', width: 390, project: 'plain' },
	{ name: 'phone-repo', mode: 'coding', width: 390, project: 'p1' },
	{ name: 'phone-short', mode: 'coding', width: 375, height: 600, project: 'scratch' },
	{ name: 'phone-narrow-no-git', mode: 'coding', width: 320, height: 660, project: 'plain' },
	{ name: 'phone-narrow-repo', mode: 'coding', width: 320, height: 660, project: 'p1' },
	{ name: 'phone-loading', mode: 'coding', width: 390, project: 'scratch', loading: true },
	{ name: 'desktop-no-project', mode: 'coding', project: 'scratch' }
];

describe.skipIf(!SHOTS)('Start page screenshots', () => {
	for (const s of STATES) {
		it(s.name, async () => {
			const width = s.width ?? 1000;
			const height = s.height ?? (s.width ? 760 : 700);
			vi.stubGlobal(
				'fetch',
				vi.fn(async (input: RequestInfo | URL) => {
					const url = String(input);
					if (url.startsWith('/api/coding/options')) {
						if (s.loading) return new Promise<Response>(() => {});
						return Response.json(s.project ? PHONE_OPTIONS : CODING_OPTIONS);
					}
					if (url.startsWith('/api/coding/branches')) {
						return Response.json(
							s.project && s.project !== 'p1' ? { isRepo: false, branches: [] } : BRANCHES
						);
					}
					return Response.json({}, { status: 404 });
				})
			);
			if (s.project) {
				localStorage.setItem(
					LAST_TASK_KEY,
					JSON.stringify({ environmentId: 'env-1', projectId: s.project })
				);
			}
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
			const screen = render(Harness, { data: pageData(s.mode, !!s.project) });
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
				if (!s.loading) {
					const title = PHONE_OPTIONS.projects.find((p) => p.id === (s.project ?? 'p1'))!.title;
					await expect.element(screen.getByLabelText(`Project: ${title}`)).toBeVisible();
				}
			}
			if (s.typed) {
				await screen.getByRole('textbox').fill(s.typed);
				await expect.element(screen.getByRole('button', { name: 'Send' })).toBeVisible();
			}
			if (s.toast) {
				render(Toaster);
				toast.success(s.toast);
				await expect.element(browserPage.getByText(s.toast)).toBeVisible();
			}
			await new Promise((r) => setTimeout(r, 600));
			const el = region.element();
			// Pages may scroll down on a short phone, never sideways.
			expect(el.scrollWidth).toBe(el.clientWidth);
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
