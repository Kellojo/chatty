import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { page } from 'vitest/browser';
import '../../../routes/layout.css';
import Harness from './__shots__/ContextBarHarness.svelte';

const STORAGE_KEY = 'chatty.codingTask.last';

const project = (id: string, title: string, isGitRepo: boolean, scratch = false) => ({
	id,
	title,
	defaultBranch: null,
	isGitRepo,
	defaultModel: null,
	defaultAutonomy: null,
	defaultWorkspaceMode: null,
	scratch
});

const OPTIONS = {
	projects: [
		project('repo', 'chatty-self-hosted-assistant', true),
		project('plain', 'meeting-notes', false),
		project('scratch', 'No project', false, true)
	],
	models: [],
	defaultModel: null,
	defaultAutonomy: 'full-access',
	defaultWorkspaceMode: 'worktree'
};
const BRANCHES = {
	isRepo: true,
	branches: [{ name: 'main', isDefault: true, current: true }]
};

afterEach(() => {
	vi.unstubAllGlobals();
	localStorage.removeItem(STORAGE_KEY);
});

describe('CodingContextBar on a phone', () => {
	const cases = [390, 320].flatMap((width) =>
		['repo', 'plain', 'scratch'].map((projectId) => ({ width, projectId }))
	);
	for (const { width, projectId } of cases) {
		it(`keeps the permissions chip on the same row (${projectId}, ${width}px)`, async () => {
			await page.viewport(width, 844);
			localStorage.setItem(STORAGE_KEY, JSON.stringify({ environmentId: 'env-1', projectId }));
			vi.stubGlobal(
				'fetch',
				vi.fn(async (url: string) => {
					if (!String(url).includes('/branches')) return Response.json(OPTIONS);
					return Response.json(projectId === 'repo' ? BRANCHES : { isRepo: false, branches: [] });
				})
			);
			const screen = render(Harness, { envCount: 2 });
			const title = OPTIONS.projects.find((p) => p.id === projectId)!.title;
			const projectChip = screen.getByLabelText(`Project: ${title}`);
			await expect.element(projectChip).toBeVisible();
			if (projectId === 'repo') {
				await expect.element(screen.getByLabelText(/in a new worktree/)).toBeVisible();
			} else if (projectId === 'plain') {
				await expect.element(screen.getByText(/^No git/)).toBeInTheDocument();
			}

			const top = (el: Element) => Math.round(el.getBoundingClientRect().top);
			const permissions = screen.getByLabelText(/^Permissions:/).element();
			expect(top(permissions)).toBe(top(projectChip.element()));

			// Shrinking to fit must still leave a short branch name readable.
			if (projectId === 'repo') {
				const name = [...screen.getByLabelText(/in a new worktree/).element().children].find(
					(el) => el.textContent?.trim() === 'main' && el.clientWidth > 0
				)!;
				expect(name.scrollWidth).toBeLessThanOrEqual(name.clientWidth);
			}
		});
	}
});
