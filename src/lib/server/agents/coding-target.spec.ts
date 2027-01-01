import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NO_PROJECT_ID, type AgentCodingTarget } from '$lib/coding-environments.js';

// The environment is remote; these are the only calls that reach it.
const getCodingOptions = vi.fn();
const getProjectBranches = vi.fn();
const resolveCodingTarget = vi.fn();
vi.mock('../t3/tasks.js', async (importOriginal) => ({
	...(await importOriginal<typeof import('../t3/tasks.js')>()),
	getCodingOptions: (...args: unknown[]) => getCodingOptions(...args),
	getProjectBranches: (...args: unknown[]) => getProjectBranches(...args),
	resolveCodingTarget: (...args: unknown[]) => resolveCodingTarget(...args)
}));

const { openDatabase } = await import('../db/index.js');
const { createCodingEnvironment } = await import('../db/repo/coding-environments.js');
const { setUserSetting } = await import('../db/repo/user-settings.js');
const { completeAgentCodingTarget } = await import('./coding-target.js');

const effort = {
	id: 'effort',
	levels: [
		{ value: 'low', label: 'Low' },
		{ value: 'high', label: 'High' }
	],
	default: 'low'
};
const model = (providerInstanceId: string, slug: string, extra = {}) => ({
	providerInstanceId,
	provider: providerInstanceId,
	providerLabel: providerInstanceId,
	model: slug,
	label: slug,
	favorite: false,
	...extra
});
const project = (id: string, extra = {}) => ({
	id,
	title: `Project ${id}`,
	defaultBranch: null,
	isGitRepo: true,
	defaultModel: null,
	defaultAutonomy: null,
	defaultWorkspaceMode: null,
	...extra
});
const OPTIONS = {
	projects: [
		project('p-1'),
		project('p-2', { defaultAutonomy: 'supervised', defaultWorkspaceMode: 'local' }),
		project(NO_PROJECT_ID, { scratch: true, isGitRepo: false })
	],
	models: [model('claude', 'opus', { effort }), model('codex', 'gpt'), model('work', 'opus')],
	defaultModel: { providerInstanceId: 'claude', model: 'opus' },
	defaultAutonomy: null,
	defaultWorkspaceMode: null
};

let db: ReturnType<typeof openDatabase>;
let envId: string;
let saved: AgentCodingTarget;

beforeEach(() => {
	db = openDatabase(':memory:');
	db.prepare(
		`INSERT INTO "user" (id, email, name, "emailVerified", "createdAt", "updatedAt", role) VALUES
		 ('u1', 'a@b.c', 'A', 0, 0, 0, 'user'), ('u2', 'd@e.f', 'D', 0, 0, 0, 'user')`
	).run();
	envId = createCodingEnvironment(db, 'u1', {
		name: 'devbox',
		baseUrl: 'https://devbox.example',
		token: 't'
	}).id;
	saved = {
		environmentId: envId,
		projectId: 'p-1',
		projectTitle: 'Project p-1',
		providerInstanceId: 'work',
		model: 'opus',
		autonomy: 'supervised',
		workspaceMode: 'worktree',
		baseBranch: 'develop',
		effort: null
	};
	getCodingOptions.mockReset().mockResolvedValue(OPTIONS);
	getProjectBranches.mockReset().mockResolvedValue({
		isRepo: true,
		branches: [
			{ name: 'feature', isDefault: false, current: true },
			{ name: 'master', isDefault: false, current: false }
		]
	});
	resolveCodingTarget
		.mockReset()
		.mockImplementation(async (_user: string, input: { projectId: string }) => ({
			project: OPTIONS.projects.find((p) => p.id === input.projectId)
		}));
});

const complete = (patch: object, existing: AgentCodingTarget | null = null, userId = 'u1') =>
	completeAgentCodingTarget(userId, patch, existing, db);

describe('a new target', () => {
	it('gets the defaults of a new task from just a project', async () => {
		expect(await complete({ environmentId: envId, projectId: 'p-1' })).toEqual({
			environmentId: envId,
			projectId: 'p-1',
			projectTitle: 'Project p-1',
			providerInstanceId: 'claude',
			model: 'opus',
			effort: { id: 'effort', value: 'low' },
			autonomy: 'auto',
			workspaceMode: 'worktree',
			baseBranch: 'master'
		});
	});

	it("uses the user's default model and the project's own settings", async () => {
		setUserSetting(db, 'u1', 'codingDefaultModel', {
			provider: 'codex',
			providerInstanceId: 'codex',
			model: 'gpt',
			effort: null
		});
		expect(await complete({ environmentId: envId, projectId: 'p-2' })).toMatchObject({
			providerInstanceId: 'codex',
			model: 'gpt',
			effort: null,
			autonomy: 'supervised',
			workspaceMode: 'local',
			baseBranch: null
		});
	});

	it('falls back to the project folder where there is no git repository', async () => {
		getProjectBranches.mockResolvedValue({ isRepo: false, branches: [] });
		const target = await complete({ environmentId: envId, projectId: 'p-1' });
		expect(target.workspaceMode).toBe('local');
		const scratch = await complete({ environmentId: envId, projectId: NO_PROJECT_ID });
		expect(scratch.workspaceMode).toBe('local');
	});

	it('takes a named model, effort level and branch', async () => {
		expect(
			await complete({
				environmentId: envId,
				projectId: 'p-2',
				model: 'opus',
				effort: 'high',
				baseBranch: 'next'
			})
		).toMatchObject({
			providerInstanceId: 'claude',
			effort: { id: 'effort', value: 'high' },
			workspaceMode: 'worktree',
			baseBranch: 'next'
		});
	});

	it('answers a missing or wrong id with the valid ones', async () => {
		await expect(complete({})).rejects.toThrow(`devbox (${envId})`);
		await expect(complete({ environmentId: 'nope' })).rejects.toThrow(`devbox (${envId})`);
		await expect(complete({ environmentId: envId })).rejects.toThrow('Project p-1 (p-1)');
		const ids = { environmentId: envId, projectId: 'p-1' };
		await expect(complete({ ...ids, model: 'nope' })).rejects.toThrow('model gpt');
		await expect(complete({ ...ids, effort: 'max' })).rejects.toThrow('Available: low; high');
	});

	it("doesn't reach another user's environment", async () => {
		await expect(complete({ environmentId: envId, projectId: 'p-1' }, null, 'u2')).rejects.toThrow(
			'no coding environment'
		);
		expect(getCodingOptions).not.toHaveBeenCalled();
	});
});

describe('a changed target', () => {
	it('keeps what was not given', async () => {
		expect(await complete({ autonomy: 'auto' }, saved)).toEqual({ ...saved, autonomy: 'auto' });
	});

	it('keeps the account when the same model is named, and its effort', async () => {
		const withEffort = {
			...saved,
			providerInstanceId: 'claude',
			effort: { id: 'effort', value: 'high' }
		};
		expect(await complete({ model: 'opus' }, saved)).toEqual(saved);
		expect(await complete({ model: 'opus' }, withEffort)).toEqual(withEffort);
		expect((await complete({ model: 'gpt' }, withEffort)).effort).toBeNull();
	});

	it("drops the old project's workspace when the project changes", async () => {
		expect(await complete({ projectId: 'p-2' }, saved)).toMatchObject({
			projectId: 'p-2',
			providerInstanceId: 'work',
			autonomy: 'supervised',
			workspaceMode: 'local',
			baseBranch: null
		});
	});
});
