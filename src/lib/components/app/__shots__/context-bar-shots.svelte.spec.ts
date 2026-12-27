import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { page as browserPage } from 'vitest/browser';
import { setMode } from 'mode-watcher';
import '../../../../routes/layout.css';
import Harness from './ContextBarHarness.svelte';

// Screenshots of the start page's project / branch bar, for UI review loops.
// Run with VITE_CONTEXT_SHOTS=<dir> (and VITE_CONTEXT_ROUND=r<N>).
const SHOTS = import.meta.env.VITE_CONTEXT_SHOTS as string | undefined;
const ROUND = (import.meta.env.VITE_CONTEXT_ROUND as string | undefined) ?? 'r1';
const STORAGE_KEY = 'chatty.codingTask.last';

const project = (id: string, title: string) => ({
	id,
	title,
	defaultBranch: null,
	isGitRepo: true,
	defaultModel: null,
	defaultAutonomy: null,
	defaultWorkspaceMode: null
});

const OPTIONS = {
	projects: [
		project('p1', 'chatty-self-hosted-assistant'),
		project('p2', 'ai-chat'),
		project('p3', 'infrastructure'),
		{ ...project('p4', 'meeting-notes'), isGitRepo: false },
		{ ...project('scratch', 'No project'), scratch: true, isGitRepo: false }
	],
	models: [
		{
			providerInstanceId: 'claudeAgent',
			provider: 'claudeAgent',
			providerLabel: 'Claude',
			model: 'claude-opus-5-5',
			label: 'Claude Opus 5.5',
			favorite: true,
			effort: {
				id: 'effort',
				levels: [
					{ value: 'low', label: 'Low' },
					{ value: 'medium', label: 'Medium' },
					{ value: 'high', label: 'High' },
					{ value: 'xhigh', label: 'Extra High' }
				],
				default: 'medium'
			}
		}
	],
	defaultModel: null,
	defaultAutonomy: 'auto-edits',
	defaultWorkspaceMode: 'worktree'
};

// T3 lists the checked-out branch first; the default isn't necessarily near the top.
const BRANCHES = {
	isRepo: true,
	branches: [
		{ name: 'feat/coding-context-bar-layout', isDefault: false, current: true },
		{ name: 'fix/offline-draft-retry', isDefault: false, current: false },
		{ name: 'main', isDefault: true, current: false },
		{ name: 'chore/upgrade-ai-sdk-v7', isDefault: false, current: false },
		{ name: 'feat/presidio-german-image', isDefault: false, current: false }
	]
};

afterEach(() => {
	document.documentElement.classList.remove('dark');
	setMode('light');
	vi.unstubAllGlobals();
	localStorage.removeItem(STORAGE_KEY);
	for (const c of document.querySelectorAll('[data-shot-column]')) c.remove();
});

type Shot = {
	name: string;
	width?: number;
	dark?: boolean;
	envCount?: number;
	projectId?: string;
	branch?: string;
	open?: 'branch' | 'project';
};

const STATES: Shot[] = [
	{ name: 'default', branch: 'main' },
	{ name: 'long-branch', branch: 'feat/coding-context-bar-layout' },
	{ name: 'two-envs-long', envCount: 2, branch: 'feat/coding-context-bar-layout' },
	{ name: 'checkout', branch: ':local' },
	{ name: 'branch-menu', open: 'branch', branch: 'feat/coding-context-bar-layout' },
	{ name: 'project-menu', open: 'project', branch: 'main' },
	{ name: 'mobile', width: 390, branch: 'feat/coding-context-bar-layout' },
	{ name: 'mobile-branch-menu', width: 390, open: 'branch', branch: 'main' },
	{ name: 'mobile-no-project', width: 390, envCount: 2, projectId: 'scratch' },
	{ name: 'mobile-no-git', width: 390, envCount: 2, projectId: 'p4' },
	{ name: 'dark-two-envs', dark: true, envCount: 2, branch: 'main' }
];

describe.skipIf(!SHOTS)('Context bar screenshots', () => {
	for (const s of STATES) {
		it(s.name, async () => {
			const width = s.width ?? 1000;
			localStorage.setItem(
				STORAGE_KEY,
				JSON.stringify({ environmentId: 'env-1', projectId: s.projectId ?? 'p1', branch: s.branch })
			);
			const branches = s.projectId === 'p4' ? { isRepo: false, branches: [] } : BRANCHES;
			vi.stubGlobal(
				'fetch',
				vi.fn(async (url: string) =>
					Response.json(String(url).includes('/branches') ? branches : OPTIONS)
				)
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
				frame.style.cssText = `position:fixed;top:0;left:0;z-index:2147483647;width:${width}px;height:700px;border:0;`;
			}
			await browserPage.viewport(width, 700);
			const screen = render(Harness, { envCount: s.envCount ?? 1 });
			const column = document.createElement('div');
			column.dataset.shotColumn = '';
			column.className = 'w-full bg-background p-4 pb-8 text-foreground';
			screen.container.parentElement!.insertBefore(column, screen.container);
			column.appendChild(screen.container);
			await expect.poll(() => column.querySelector('[aria-label^="Permissions"]')).not.toBeNull();
			await new Promise((r) => setTimeout(r, 400));
			if (s.open) {
				const label = s.open === 'branch' ? /worktree|checkout/i : /^Project:/;
				await browserPage.getByRole('combobox', { name: label }).click();
				await expect.poll(() => document.querySelector('[role="listbox"]')).not.toBeNull();
				await new Promise((r) => setTimeout(r, 400));
				await browserPage.screenshot({ path: `${SHOTS}/${ROUND}-${s.name}.png`, scale: 'css' });
			} else {
				await browserPage.screenshot({
					path: `${SHOTS}/${ROUND}-${s.name}.png`,
					scale: 'css',
					element: column
				});
			}
		});
	}
});
