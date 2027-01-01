// Turns what a chat model says about where a coding agent runs (the `agents`
// MCP tools) into a full coding target. The Agents page offers pickers; a model
// only gets names and ids, so everything it leaves out gets the same defaults
// the pickers start with, and a wrong id is answered with the valid ones.

import {
	effectiveDefaultModel,
	type AgentCodingTarget,
	type CodingEffort,
	type CodingModelOption,
	type CodingWorkspaceMode
} from '$lib/coding-environments.js';
import type { AgentCodingTargetPatch } from '../agentInput.js';
import { getDb, type Db } from '../db/index.js';
import { listCodingEnvironments } from '../db/repo/coding-environments.js';
import { getUserSettings } from '../db/repo/user-settings.js';
import { CodingTaskError, getCodingOptions, getProjectBranches } from '../t3/tasks.js';
import { resolveAgentCodingTarget } from './coding-runs.js';

export const NO_CODING_ENVIRONMENT =
	'the user has no coding environment set up; they can connect one in Settings → Coding environments';

/** Most choices listed in an error. */
const MAX_CHOICES = 60;

function invalid(problem: string, choices: string[]): CodingTaskError {
	const more = choices.length > MAX_CHOICES ? `; and ${choices.length - MAX_CHOICES} more` : '';
	return new CodingTaskError(
		400,
		`${problem}. Available: ${choices.slice(0, MAX_CHOICES).join('; ') || 'none'}${more}`
	);
}

type CodingOptions = Awaited<ReturnType<typeof getCodingOptions>>;
type CodingProject = CodingOptions['projects'][number];
type ModelPick = Pick<AgentCodingTarget, 'providerInstanceId' | 'model'> & {
	effort: CodingEffort | null;
};

/** The named model, else the saved one (`current`), else the user's default for new tasks. */
function pickModel(
	patch: AgentCodingTargetPatch,
	current: AgentCodingTarget | null,
	options: CodingOptions,
	project: CodingProject,
	db: Db,
	userId: string
): ModelPick {
	const { models } = options;
	let pick: ModelPick;
	if (patch.model || patch.providerInstanceId) {
		const model = patch.model ?? current?.model;
		const matches = models.filter(
			(m) =>
				m.model === model &&
				(!patch.providerInstanceId || m.providerInstanceId === patch.providerInstanceId)
		);
		const match =
			matches.find((m) => m.providerInstanceId === current?.providerInstanceId) ?? matches[0];
		if (!match) {
			throw invalid(
				'Unknown coding model',
				models.map(
					(m) => `${m.label} (model ${m.model}, providerInstanceId ${m.providerInstanceId})`
				)
			);
		}
		const same =
			match.model === current?.model && match.providerInstanceId === current.providerInstanceId;
		pick = { ...modelRef(match), effort: same ? (current.effort ?? null) : null };
	} else if (current) {
		pick = { ...modelRef(current), effort: current.effort ?? null };
	} else {
		const start = effectiveDefaultModel(
			models,
			getUserSettings(db, userId).codingDefaultModel,
			project.defaultModel ?? options.defaultModel
		);
		if (!start) throw new CodingTaskError(409, 'The coding environment offers no models');
		const { effort } = start.model;
		pick = {
			...modelRef(start.model),
			effort: effort && start.effort ? { id: effort.id, value: start.effort } : null
		};
	}

	if (patch.effort === undefined) return pick;
	if (patch.effort === null) return { ...pick, effort: null };
	const offered = models.find(
		(m) => m.model === pick.model && m.providerInstanceId === pick.providerInstanceId
	)?.effort;
	if (!offered?.levels.some((l) => l.value === patch.effort)) {
		throw invalid(
			`Unknown effort level for ${pick.model}`,
			offered?.levels.map((l) => l.value) ?? []
		);
	}
	return { ...pick, effort: { id: offered.id, value: patch.effort } };
}

const modelRef = ({
	providerInstanceId,
	model
}: Pick<CodingModelOption, 'providerInstanceId' | 'model'>) => ({ providerInstanceId, model });

/** Where runs work in the project: what was named, else what was saved for it, else its defaults. */
async function pickWorkspace(
	patch: AgentCodingTargetPatch,
	current: AgentCodingTarget | null,
	options: CodingOptions,
	target: { userId: string; environmentId: string; project: CodingProject },
	db: Db
): Promise<{ workspaceMode: CodingWorkspaceMode; baseBranch: string | null }> {
	const { project } = target;
	// Naming a branch asks for a worktree from it.
	const named =
		patch.workspaceMode ?? (patch.baseBranch ? 'worktree' : undefined) ?? current?.workspaceMode;
	const mode =
		named ??
		(project.scratch
			? 'local'
			: (project.defaultWorkspaceMode ?? options.defaultWorkspaceMode ?? 'worktree'));
	if (mode === 'local') return { workspaceMode: 'local', baseBranch: null };
	const baseBranch =
		patch.baseBranch ?? (patch.baseBranch === undefined ? current?.baseBranch : null);
	if (baseBranch) return { workspaceMode: 'worktree', baseBranch };

	const { isRepo, branches } = await getProjectBranches(
		target.userId,
		target.environmentId,
		project.id,
		db
	);
	// Only a default gives way; a worktree asked for is refused when the target is checked.
	if (!isRepo && !named) return { workspaceMode: 'local', baseBranch: null };
	const branch =
		branches.find((b) => b.isDefault) ??
		branches.find((b) => b.name === 'main' || b.name === 'master') ??
		branches.find((b) => b.current) ??
		branches[0];
	return { workspaceMode: 'worktree', baseBranch: branch?.name ?? null };
}

/**
 * The full target for a create (`existing` null) or an update, where fields
 * left out keep their saved value as long as it still applies: models belong to
 * the environment, the workspace to the project.
 */
export async function completeAgentCodingTarget(
	userId: string,
	patch: AgentCodingTargetPatch,
	existing: AgentCodingTarget | null,
	db: Db = getDb()
): Promise<AgentCodingTarget> {
	const environments = listCodingEnvironments(db, userId).filter((e) => e.enabled === 1);
	if (environments.length === 0) throw new CodingTaskError(409, NO_CODING_ENVIRONMENT);
	const environmentId = patch.environmentId ?? existing?.environmentId;
	if (!environmentId || !environments.some((e) => e.id === environmentId)) {
		throw invalid(
			environmentId ? 'Unknown environmentId' : 'codingTarget needs an environmentId',
			environments.map((e) => `${e.name} (${e.id})`)
		);
	}
	const inEnvironment = existing?.environmentId === environmentId ? existing : null;

	const options = await getCodingOptions(userId, environmentId, db);
	const projectId = patch.projectId ?? inEnvironment?.projectId;
	const project = options.projects.find((p) => p.id === projectId);
	if (!project) {
		throw invalid(
			projectId ? 'Unknown projectId' : 'codingTarget needs a projectId',
			options.projects.map((p) => `${p.title} (${p.id})`)
		);
	}
	const inProject = inEnvironment?.projectId === project.id ? inEnvironment : null;

	const { effort, ...model } = pickModel(patch, inEnvironment, options, project, db, userId);
	const workspace = await pickWorkspace(
		patch,
		inProject,
		options,
		{ userId, environmentId, project },
		db
	);
	return resolveAgentCodingTarget(
		userId,
		{
			environmentId,
			projectId: project.id,
			...model,
			effort,
			autonomy:
				patch.autonomy ??
				existing?.autonomy ??
				project.defaultAutonomy ??
				options.defaultAutonomy ??
				'auto',
			...workspace
		},
		db
	);
}
