// Coding tasks: chat conversations whose replies come from a coding agent on a
// connected T3 Code server. This module holds the request-facing operations;
// the long-lived mirroring lives in ./follower.ts.

import { randomUUID } from 'node:crypto';
import type { UIMessage } from 'ai';
import type {
	CodingAutonomy,
	CodingDefaultModel,
	CodingEffort,
	CodingModelOption,
	CodingProjectOption,
	CodingWorkspaceMode
} from '$lib/coding-environments.js';
import {
	codingDeclineOption,
	LINK_DECLINE_OPTION,
	NO_PROJECT_ID,
	NO_PROJECT_TITLE,
	repositoryName,
	SECRET_DECLINE_OPTION
} from '$lib/coding-environments.js';
import type { BoardContext } from '$lib/boards/context.js';
import { autonomyFromRuntimeMode, CODING_RUNTIME_MODES } from '$lib/coding-task-details.js';
import { selectedBoardItems } from '../boards/prompt.js';
import { hasBoard } from '../boards/repo.js';
import { createStreamReplayResponse } from '../chat/replay.js';
import { decryptSecret } from '../crypto.js';
import { getDb, type Db } from '../db/index.js';
import {
	claimCodingDraft,
	recordCodingRequestAnswer,
	createCodingConversation,
	getCodingConversation,
	getCodingConversationForUser,
	hasProposedCodingTask,
	listLiveCodingConversations,
	updateCodingConversation,
	type CodingConversationRow,
	type CodingTaskProposalRef
} from '../db/repo/coding-conversations.js';
import { getCodingEnvironment, type CodingEnvironmentRow } from '../db/repo/coding-environments.js';
import { createConversation, getConversation } from '../db/repo/conversations.js';
import { createMessage, extractText, listMessages } from '../db/repo/messages.js';
import { publishServerEvent } from '../events/bus.js';
import { createLogger } from '../logger.js';
import {
	ATTACHMENTS_ONLY_TEXT,
	CodingAttachmentError,
	readCodingAttachments,
	uploadCodingAttachments,
	type CodingUpload
} from './attachments.js';
import { t3HttpGet, T3ClientError } from './client.js';
import { modelSelection, parseStoredEffort } from './effort.js';
import { ensureFollower, getFollower } from './follower.js';
import { codingTurnContext } from './turn-context.js';
import { withT3Connection } from './pool.js';
import {
	parseFavorites,
	parseModelSelection,
	parseModels,
	resolveDefaultModel
} from './options.js';

const log = createLogger('t3-tasks');

export class CodingTaskError extends Error {
	constructor(
		readonly status: number,
		message: string
	) {
		super(message);
		this.name = 'CodingTaskError';
	}
}

/** Maps Chatty's autonomy choice to T3's runtime mode. */
export const RUNTIME_MODES: Record<CodingAutonomy, string> = CODING_RUNTIME_MODES;

const workspaceModeFromEnvMode = (mode: unknown): CodingWorkspaceMode | null =>
	mode === 'local' ? 'local' : mode === 'worktree' ? 'worktree' : null;

export function asTaskError(e: unknown, fallback: string): CodingTaskError {
	if (e instanceof CodingTaskError) return e;
	if (e instanceof T3ClientError) {
		return new CodingTaskError(e.kind === 'unauthorized' ? 403 : 502, e.message);
	}
	log.error(fallback, { error: e instanceof Error ? e.message : String(e) });
	return new CodingTaskError(500, fallback);
}

function requireEnvironment(db: Db, userId: string, environmentId: string): CodingEnvironmentRow {
	const env = getCodingEnvironment(db, userId, environmentId);
	if (!env) throw new CodingTaskError(404, 'Coding environment not found');
	if (env.enabled !== 1) throw new CodingTaskError(409, 'This coding environment is disabled');
	return env;
}

/** One-off calls share the environment's socket with its followers (see ./pool.ts). */
const withConnection = withT3Connection;

type Rec = Record<string, unknown>;
const rec = (v: unknown): Rec | null =>
	v && typeof v === 'object' && !Array.isArray(v) ? (v as Rec) : null;
const str = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 ? v : null);

interface RemoteProject {
	id: string;
	title: string;
	workspaceRoot: string | null;
	isGitRepo: boolean;
	defaultModel: CodingDefaultModel | null;
	defaultWorkspaceMode: CodingWorkspaceMode | null;
}

/** "No project" until a task starts (see NO_PROJECT_ID). */
const NO_PROJECT: RemoteProject = {
	id: NO_PROJECT_ID,
	title: NO_PROJECT_TITLE,
	workspaceRoot: null,
	isGitRepo: false,
	defaultModel: null,
	defaultWorkspaceMode: 'local'
};

/**
 * T3's own scratch project (`<T3 home>/scratch`, titled "No project"). T3
 * doesn't flag it in the project list, so it's recognised by what T3 creates;
 * Chatty offers it as NO_PROJECT instead.
 */
const isScratchProject = (p: Rec) =>
	p.title === NO_PROJECT_TITLE &&
	typeof p.workspaceRoot === 'string' &&
	/[\\/]scratch[\\/]?$/.test(p.workspaceRoot);

async function listRemoteProjects(env: CodingEnvironmentRow): Promise<RemoteProject[]> {
	const body = rec(await t3HttpGet(env.base_url, decryptSecret(env.token_enc), '/api/projects'));
	const projects = Array.isArray(body?.projects) ? body.projects : [];
	return projects
		.map(rec)
		.filter(
			(p): p is Rec =>
				p !== null && !!str(p.id) && !p.deletedAt && !p.archivedAt && !isScratchProject(p)
		)
		.map((p) => ({
			id: String(p.id),
			title: str(p.title) ?? String(p.id),
			workspaceRoot: str(p.workspaceRoot),
			isGitRepo: rec(p.repositoryIdentity) !== null,
			defaultModel: parseModelSelection(p.defaultModelSelection),
			defaultWorkspaceMode: workspaceModeFromEnvMode(p.defaultThreadEnvMode)
		}))
		.sort((a, b) => a.title.localeCompare(b.title));
}

export async function getCodingOptions(
	userId: string,
	environmentId: string,
	db: Db = getDb()
): Promise<{
	projects: CodingProjectOption[];
	models: CodingModelOption[];
	defaultModel: CodingDefaultModel | null;
	defaultAutonomy: CodingAutonomy | null;
	defaultWorkspaceMode: CodingWorkspaceMode | null;
}> {
	const env = requireEnvironment(db, userId, environmentId);
	try {
		const [projects, config] = await Promise.all([
			listRemoteProjects(env),
			withConnection(env, (conn) => conn.call('server.getConfig', {}))
		]);
		// T3 resolves a new thread's defaults as: project override, then the
		// project's own setting, then the user's server-wide settings. Mirror
		// that so Chatty starts the same way.
		const settings = rec(rec(config)?.settings);
		const models = parseModels(config, parseFavorites(settings));
		const overrides = rec(settings?.projectSettingsOverrides);
		const override = (projectId: string) => rec(overrides?.[projectId]);
		const serverDefault = parseModelSelection(settings?.defaultModelSelection);
		return {
			// "No project" last, so a real project is the default pick.
			projects: [...projects, NO_PROJECT].map((p) => ({
				id: p.id,
				title: p.title,
				...(p === NO_PROJECT ? { scratch: true } : {}),
				defaultBranch: null,
				isGitRepo: p.isGitRepo,
				defaultModel: resolveDefaultModel(
					[
						parseModelSelection(override(p.id)?.defaultModelSelection),
						p.defaultModel,
						serverDefault
					],
					models
				),
				defaultAutonomy: autonomyFromRuntimeMode(override(p.id)?.defaultRuntimeMode),
				defaultWorkspaceMode:
					workspaceModeFromEnvMode(override(p.id)?.defaultThreadEnvMode) ?? p.defaultWorkspaceMode
			})),
			models,
			defaultModel: resolveDefaultModel([serverDefault], models),
			defaultAutonomy: autonomyFromRuntimeMode(settings?.defaultRuntimeMode),
			defaultWorkspaceMode: workspaceModeFromEnvMode(settings?.defaultThreadEnvMode)
		};
	} catch (e) {
		throw asTaskError(e, 'Could not load options from the coding environment');
	}
}

export async function getProjectBranches(
	userId: string,
	environmentId: string,
	projectId: string,
	db: Db = getDb()
): Promise<{
	isRepo: boolean;
	branches: { name: string; isDefault: boolean; current: boolean }[];
}> {
	const env = requireEnvironment(db, userId, environmentId);
	if (projectId === NO_PROJECT_ID) return { isRepo: false, branches: [] };
	try {
		const project = (await listRemoteProjects(env)).find((p) => p.id === projectId);
		if (!project) throw new CodingTaskError(404, 'Project not found on this environment');
		if (!project.workspaceRoot) return { isRepo: false, branches: [] };
		const result = rec(
			await withConnection(env, (conn) =>
				conn.call('vcs.listRefs', { cwd: project.workspaceRoot, refKind: 'local', limit: 50 })
			)
		);
		const refs = Array.isArray(result?.refs) ? result.refs : [];
		return {
			isRepo: result?.isRepo === true,
			branches: refs
				.map(rec)
				.filter((r): r is Rec => r !== null && !!str(r.name) && r.isRemote !== true)
				.map((r) => ({
					name: String(r.name),
					isDefault: r.isDefault === true,
					current: r.current === true
				}))
		};
	} catch (e) {
		throw asTaskError(e, 'Could not load branches from the coding environment');
	}
}

const CLONE_TIMEOUT_MS = 10 * 60_000;

/** `owner/repo` (GitHub shorthand) rather than a full clone URL. */
const isRepoShorthand = (source: string) => /^[\w.-]+\/[\w.-]+$/.test(source);

export interface CodingFolderEntry {
	name: string;
	path: string;
}

/**
 * Folder suggestions on the environment for a partially typed path (`~/co`,
 * `/srv/`). Same lookup as T3's own "add project" path field: folders in the
 * parent of the typed path whose name starts with its last segment.
 * A path that can't be read yet (still being typed) gives no suggestions.
 */
export async function browseCodingFolders(
	userId: string,
	environmentId: string,
	partialPath: string,
	db: Db = getDb()
): Promise<{ parentPath: string | null; entries: CodingFolderEntry[] }> {
	const env = requireEnvironment(db, userId, environmentId);
	try {
		const result = rec(
			await withConnection(env, (conn) => conn.call('filesystem.browse', { partialPath }))
		);
		const entries = Array.isArray(result?.entries) ? result.entries : [];
		return {
			parentPath: str(result?.parentPath),
			entries: entries
				.map(rec)
				.filter((e): e is Rec => e !== null && !!str(e.name) && !!str(e.fullPath))
				.map((e) => ({ name: String(e.name), path: String(e.fullPath) }))
		};
	} catch (e) {
		if (e instanceof T3ClientError && e.kind === 'remote') return { parentPath: null, entries: [] };
		throw asTaskError(e, 'Could not list folders on the coding environment');
	}
}

/** Path equality across separators, trailing slashes and (on Windows-style paths) case. */
function samePath(a: string, b: string): boolean {
	const norm = (p: string) => {
		const trimmed = p.replace(/[\\/]+$/, '').replace(/\\/g, '/');
		return /^[a-z]:\//i.test(trimmed) ? trimmed.toLowerCase() : trimmed;
	};
	return norm(a) === norm(b);
}

export interface CreateCodingProjectInput {
	environmentId: string;
	title: string;
	/** Clone source (`owner/repo` or a git URL). */
	repository?: string;
	/** Existing folder on the environment to add as is. */
	path?: string;
}

/**
 * Creates a project on the environment: a fresh git repository named after
 * `title`, a clone of `repository` into the user's T3 project folder, or an
 * existing folder at `path`.
 */
export async function createCodingProject(
	userId: string,
	input: CreateCodingProjectInput,
	db: Db = getDb()
): Promise<{ project: { id: string; title: string }; warning: string | null }> {
	const env = requireEnvironment(db, userId, input.environmentId);
	try {
		if (input.path) return await addExistingFolder(env, input.title, input.path);
		if (!input.repository) {
			const result = rec(
				await withConnection(env, (conn) => conn.call('projects.createNew', { name: input.title }))
			);
			const projectId = str(result?.projectId);
			if (!projectId) throw new CodingTaskError(502, 'The environment did not return a project');
			const commitError = str(result?.commitError);
			return {
				project: { id: projectId, title: input.title },
				warning: commitError ? `Project created, but the first commit failed: ${commitError}` : null
			};
		}

		const source = input.repository.trim();
		const folder = repositoryName(source);
		if (!folder) throw new CodingTaskError(400, 'Enter a repository as owner/repo or a git URL');
		return await withConnection(env, async (conn) => {
			const config = rec(await conn.call('server.getConfig', {}));
			// Same destination T3's own "clone" dialog proposes.
			const base = str(rec(config?.settings)?.addProjectBaseDirectory) ?? '~';
			const destinationPath = `${base.replace(/[\\/]+$/, '')}/${folder}`;
			const cloned = rec(
				await conn.call(
					'sourceControl.cloneRepository',
					{
						destinationPath,
						protocol: 'auto',
						...(isRepoShorthand(source)
							? { provider: 'github', repository: source }
							: { remoteUrl: source })
					},
					CLONE_TIMEOUT_MS
				)
			);
			const cwd = str(cloned?.cwd);
			if (!cwd) throw new CodingTaskError(502, 'The environment did not report the clone location');
			const projectId = randomUUID();
			await conn.call('projects.mutate', {
				type: 'project.create',
				commandId: randomUUID(),
				projectId,
				title: input.title,
				workspaceRoot: cwd
			});
			return { project: { id: projectId, title: input.title }, warning: null };
		});
	} catch (e) {
		if (e instanceof T3ClientError && e.kind === 'unauthorized' && input.repository) {
			throw new CodingTaskError(
				403,
				'This environment was paired without permission to clone. Re-pair it in Settings → Environments, then try again.'
			);
		}
		throw asTaskError(e, 'Could not create the project');
	}
}

/**
 * Registers an existing folder as a project. T3's `projects.mutate` reports
 * every failure as a bare "Failed to mutate project.", so the likely mistakes
 * (missing folder, folder already a project) are checked first.
 */
async function addExistingFolder(
	env: CodingEnvironmentRow,
	title: string,
	rawPath: string
): Promise<{ project: { id: string; title: string }; warning: null }> {
	const path = rawPath.trim();
	return await withConnection(env, async (conn) => {
		// Browsing "<path>/" resolves `~` and relative bits to the absolute
		// folder, and fails when it doesn't exist or isn't a folder.
		let workspaceRoot: string | null;
		try {
			const listed = rec(
				await conn.call('filesystem.browse', { partialPath: `${path.replace(/[\\/]+$/, '')}/` })
			);
			workspaceRoot = str(listed?.parentPath);
		} catch (e) {
			if (e instanceof T3ClientError && e.kind === 'remote') {
				throw new CodingTaskError(400, `No folder at ${path} on ${env.name}`);
			}
			throw e;
		}
		if (!workspaceRoot)
			throw new CodingTaskError(502, 'The environment did not resolve the folder');

		const existing = (await listRemoteProjects(env)).find(
			(p) => p.workspaceRoot && samePath(p.workspaceRoot, workspaceRoot)
		);
		if (existing) {
			throw new CodingTaskError(409, `This folder is already the project “${existing.title}”`);
		}

		const projectId = randomUUID();
		try {
			await conn.call('projects.mutate', {
				type: 'project.create',
				commandId: randomUUID(),
				projectId,
				title,
				workspaceRoot
			});
		} catch (e) {
			if (e instanceof T3ClientError && e.kind === 'remote') {
				// Most often the folder belongs to an archived project, which the list above hides.
				throw new CodingTaskError(
					409,
					`${env.name} would not add this folder. Is it an archived project in T3 Code?`
				);
			}
			throw e;
		}
		return { project: { id: projectId, title }, warning: null };
	});
}

export interface CreateCodingTaskInput {
	environmentId: string;
	projectId: string;
	providerInstanceId: string;
	model: string;
	/** Reasoning effort; left out, the model's default applies. */
	effort?: CodingEffort | null;
	autonomy: CodingAutonomy;
	workspaceMode: CodingWorkspaceMode;
	baseBranch?: string | null;
}

/**
 * Checks a coding target against the user's environments and the remote
 * project list. Used before creating a task and when saving a coding agent.
 */
export async function resolveCodingTarget(
	userId: string,
	input: Pick<CreateCodingTaskInput, 'environmentId' | 'projectId' | 'workspaceMode'>,
	db: Db = getDb()
): Promise<{ env: CodingEnvironmentRow; project: RemoteProject }> {
	const env = requireEnvironment(db, userId, input.environmentId);
	if (input.projectId === NO_PROJECT_ID) {
		if (input.workspaceMode === 'worktree') {
			throw new CodingTaskError(
				400,
				'Worktrees need a project; without one the agent gets its own folder'
			);
		}
		return { env, project: NO_PROJECT };
	}
	let project: RemoteProject | undefined;
	try {
		project = (await listRemoteProjects(env)).find((p) => p.id === input.projectId);
	} catch (e) {
		throw asTaskError(e, 'Could not reach the coding environment');
	}
	if (!project) throw new CodingTaskError(404, 'Project not found on this environment');
	if (input.workspaceMode === 'worktree' && !project.isGitRepo) {
		// T3 fills in `repositoryIdentity` a moment after a project is added, so a
		// brand-new project looks like it has no git yet. Ask git before refusing.
		if (!(await isGitWorkspace(env, project.workspaceRoot))) {
			throw new CodingTaskError(400, 'Worktrees need a git repository; use the project checkout');
		}
		project = { ...project, isGitRepo: true };
	}
	return { env, project };
}

/** T3's scratch project id, created on first use like T3's own "No project" threads. */
async function ensureScratchProject(env: CodingEnvironmentRow): Promise<string> {
	try {
		const result = rec(
			await withConnection(env, (conn) => conn.call('projects.ensureScratch', {}))
		);
		const projectId = str(result?.projectId);
		if (!projectId) throw new CodingTaskError(502, 'The environment did not return a project');
		return projectId;
	} catch (e) {
		throw asTaskError(e, 'Could not start a task without a project');
	}
}

async function isGitWorkspace(env: CodingEnvironmentRow, cwd: string | null): Promise<boolean> {
	if (!cwd) return false;
	try {
		const result = rec(
			await withConnection(env, (conn) =>
				conn.call('vcs.listRefs', { cwd, refKind: 'local', limit: 1 })
			)
		);
		return result?.isRepo === true;
	} catch (e) {
		throw asTaskError(e, 'Could not reach the coding environment');
	}
}

/**
 * Creates the conversation + task record. Nothing runs remotely yet: the task
 * starts with the first message sent through the normal chat flow (or
 * `launchCodingTask`).
 */
export async function createCodingTask(
	userId: string,
	input: CreateCodingTaskInput,
	db: Db = getDb(),
	opts: {
		title?: string;
		/** Runs before `chat.created` is published (e.g. to link an agent run first). */
		onCreated?: (conversationId: string) => void;
		/** The chat's `propose_coding_task` call this task starts; each starts one task. */
		proposal?: CodingTaskProposalRef;
	} = {}
) {
	const proposal = opts.proposal;
	if (proposal) {
		// The chat is the user's own: a task can't be attached to someone else's.
		if (!getConversation(db, userId, proposal.conversationId)) {
			throw new CodingTaskError(404, 'The chat proposing this task was not found');
		}
		if (hasProposedCodingTask(db, proposal)) {
			throw new CodingTaskError(409, 'This proposed task was already started');
		}
	}
	const { env, project } = await resolveCodingTarget(userId, input, db);
	const projectId = project === NO_PROJECT ? await ensureScratchProject(env) : project.id;
	return insertCodingTask(db, userId, input, {
		...opts,
		environmentId: env.id,
		project: { id: projectId, title: project.title }
	});
}

/**
 * Saves a task while its environment is unreachable: nothing is sent to it,
 * and the target is taken as given (the client's last known projects). It is
 * checked when the draft is started (`startCodingDraft`); the chat's first
 * message is kept until then.
 */
export function createCodingDraft(
	userId: string,
	input: CreateCodingTaskInput & { projectTitle: string },
	db: Db = getDb()
) {
	const env = requireEnvironment(db, userId, input.environmentId);
	const noProject = input.projectId === NO_PROJECT_ID;
	if (noProject && input.workspaceMode === 'worktree') {
		throw new CodingTaskError(
			400,
			'Worktrees need a project; without one the agent gets its own folder'
		);
	}
	return insertCodingTask(db, userId, input, {
		environmentId: env.id,
		project: { id: input.projectId, title: noProject ? NO_PROJECT_TITLE : input.projectTitle },
		draft: true
	});
}

/** Writes a new task's conversation and record, announcing the new chat. */
function insertCodingTask(
	db: Db,
	userId: string,
	input: CreateCodingTaskInput,
	opts: {
		environmentId: string;
		project: { id: string; title: string };
		title?: string;
		onCreated?: (conversationId: string) => void;
		proposal?: CodingTaskProposalRef;
		draft?: boolean;
	}
) {
	const { proposal } = opts;
	const conversation = db.transaction(() => {
		// Checked again inside the write: two starts can both pass the check before.
		if (proposal && hasProposedCodingTask(db, proposal)) {
			throw new CodingTaskError(409, 'This proposed task was already started');
		}
		const conv = createConversation(db, userId, {
			kind: 'chat',
			title: opts.title?.trim().slice(0, 200) ?? '',
			// Coding chats run on a T3 machine and are never private.
			private: false
		});
		createCodingConversation(db, {
			conversationId: conv.id,
			environmentId: opts.environmentId,
			projectId: opts.project.id,
			projectTitle: opts.project.title,
			providerInstanceId: input.providerInstanceId,
			model: input.model,
			effort: input.effort,
			runtimeMode: RUNTIME_MODES[input.autonomy],
			workspaceMode: input.workspaceMode,
			baseBranch: input.workspaceMode === 'worktree' ? (input.baseBranch ?? null) : null,
			proposal,
			draft: opts.draft
		});
		opts.onCreated?.(conv.id);
		return conv;
	})();
	publishServerEvent(userId, { type: 'chat.created', conversationId: conversation.id });
	return { conversation, coding: getCodingConversation(db, conversation.id)! };
}

/**
 * Starts a draft: checks its target against the environment (it stays a draft
 * while that is unreachable), then sends the draft's message as the task's
 * first. A failed launch leaves a failed task, retried like any other.
 */
export async function startCodingDraft(
	userId: string,
	conversationId: string,
	db: Db = getDb()
): Promise<CodingConversationRow> {
	const row = getCodingConversationForUser(db, userId, conversationId);
	if (!row) throw new CodingTaskError(404, 'Coding task not found');
	if (row.status !== 'draft') throw new CodingTaskError(409, 'This task was already started');
	if (!row.environment_id) {
		throw new CodingTaskError(409, 'The coding environment for this task was removed');
	}
	const draftMessage = listMessages(db, conversationId).findLast((m) => m.role === 'user');
	if (!draftMessage) throw new CodingTaskError(400, 'Write the task first');

	const { env, project } = await resolveCodingTarget(
		userId,
		{
			environmentId: row.environment_id,
			projectId: row.project_id,
			workspaceMode: row.workspace_mode
		},
		db
	);
	const projectId = project === NO_PROJECT ? await ensureScratchProject(env) : project.id;
	if (!claimCodingDraft(db, conversationId, { id: projectId, title: project.title })) {
		throw new CodingTaskError(409, 'This task was already started');
	}
	publishServerEvent(userId, { type: 'coding.task.updated', conversationId });
	const message: UIMessage = {
		id: draftMessage.id,
		role: 'user',
		parts: JSON.parse(draftMessage.parts) as UIMessage['parts']
	};
	await startCodingTurn(userId, getCodingConversation(db, conversationId)!, message, db);
	return getCodingConversation(db, conversationId)!;
}

/** Longest first message a launch accepts (hand-offs, agent prompts). */
export const MAX_LAUNCH_PROMPT = 20_000;

/** A conversation title from the start of a prompt. */
function titleFromPrompt(text: string): string {
	const raw = text.trim().replace(/\s+/g, ' ');
	if (raw.length <= 50) return raw;
	const cut = raw.lastIndexOf(' ', 50);
	return (cut > 10 ? raw.slice(0, cut) : raw.slice(0, 50)) + '…';
}

/**
 * Creates a coding task and sends `prompt` as its first message, so the remote
 * agent starts right away. The task stays (with its error) when launching fails.
 */
export async function launchCodingTask(
	userId: string,
	input: CreateCodingTaskInput & { prompt: string; title?: string },
	db: Db = getDb(),
	opts: {
		onCreated?: (conversationId: string) => void;
		proposal?: CodingTaskProposalRef;
		/** Instructions for the agent that the chat doesn't show. */
		runNote?: string | null;
	} = {}
) {
	const prompt = input.prompt.trim();
	if (!prompt) throw new CodingTaskError(400, 'Message is empty');
	if (prompt.length > MAX_LAUNCH_PROMPT) throw new CodingTaskError(400, 'Message is too long');
	const created = await createCodingTask(userId, input, db, {
		title: input.title || titleFromPrompt(prompt),
		onCreated: opts.onCreated,
		proposal: opts.proposal
	});
	const messageId = randomUUID();
	createMessage(db, {
		id: messageId,
		conversationId: created.conversation.id,
		role: 'user',
		parts: [{ type: 'text', text: prompt }],
		status: 'complete'
	});
	const context = codingTurnContext({
		conversationId: created.conversation.id,
		first: true,
		hasCanvas: false,
		runNote: opts.runNote
	});
	const text = `${prompt}\n\n${context}`;
	await sendCodingTurn(userId, created.coding, { id: messageId, text }, db);
	return {
		conversation: created.conversation,
		coding: getCodingConversation(db, created.conversation.id)!
	};
}

/**
 * Sends a user message to the task's thread (launching it on the first
 * message) and returns the streaming response for the reply.
 */
export async function startCodingTurn(
	userId: string,
	coding: CodingConversationRow,
	message: UIMessage,
	db: Db = getDb(),
	/** The canvas selection sent with the message (see codingTurnContext). */
	extra: { board?: BoardContext } = {}
): Promise<Response> {
	let files: CodingUpload[];
	try {
		files = await readCodingAttachments(db, coding.conversation_id, message.parts);
	} catch (e) {
		if (e instanceof CodingAttachmentError) throw new CodingTaskError(400, e.message);
		throw e;
	}
	const typed =
		extractText(message.parts).trim() || (files.length > 0 ? ATTACHMENTS_ONLY_TEXT : '');
	if (!typed) throw new CodingTaskError(400, 'Message is empty');
	const context = codingTurnContext({
		conversationId: coding.conversation_id,
		first: !coding.thread_id,
		hasCanvas: hasBoard(db, coding.conversation_id),
		selected: selectedBoardItems(db, coding.conversation_id, extra.board)
	});
	const text = `${typed}\n\n${context}`;
	await sendCodingTurn(userId, coding, { id: message.id, text, files }, db);
	return createStreamReplayResponse(coding.conversation_id) ?? new Response(null, { status: 204 });
}

/** Tail of each conversation's chain of turns being sent (see `sendCodingTurn`). */
const turnChains = new Map<string, Promise<void>>();

/**
 * Runs `fn` after every earlier call for the same conversation has settled, so
 * two messages sent at once can't both launch a thread.
 */
async function serializedByConversation<T>(
	conversationId: string,
	fn: () => Promise<T>
): Promise<T> {
	const previous = turnChains.get(conversationId) ?? Promise.resolve();
	const result = previous.then(fn);
	const tail = result.then(
		() => undefined,
		() => undefined
	);
	turnChains.set(conversationId, tail);
	try {
		return await result;
	} finally {
		if (turnChains.get(conversationId) === tail) turnChains.delete(conversationId);
	}
}

/** A user message on its way to the thread. */
interface CodingTurnMessage {
	id: string;
	text: string;
	/** Attachments, uploaded to T3 right before the message is sent. */
	files?: readonly CodingUpload[];
}

/** Launches the thread on the first message, otherwise sends a follow-up. */
function sendCodingTurn(
	userId: string,
	coding: CodingConversationRow,
	message: CodingTurnMessage,
	db: Db
): Promise<void> {
	return serializedByConversation(coding.conversation_id, () =>
		// Re-read: a turn sent just before may have launched the thread.
		sendCodingTurnNow(
			userId,
			getCodingConversation(db, coding.conversation_id) ?? coding,
			message,
			db
		)
	);
}

async function sendCodingTurnNow(
	userId: string,
	coding: CodingConversationRow,
	message: CodingTurnMessage,
	db: Db
): Promise<void> {
	if (!coding.environment_id) {
		throw new CodingTaskError(409, 'The coding environment for this task was removed');
	}
	const env = requireEnvironment(db, userId, coding.environment_id);
	const { text } = message;

	const threadId = coding.thread_id ?? randomUUID();
	const follower = ensureFollower({
		conversationId: coding.conversation_id,
		userId,
		env,
		threadId
	});
	follower.beginTurn(message.id);
	try {
		const files = message.files ?? [];
		const attachments =
			files.length === 0
				? []
				: await withConnection(env, (conn) =>
						uploadCodingAttachments(conn, env, { threadId, messageId: message.id, files })
					);
		if (!coding.thread_id) {
			updateCodingConversation(db, coding.conversation_id, {
				threadId,
				status: 'starting',
				lastError: null
			});
			const conversation = getConversation(db, userId, coding.conversation_id);
			await follower.launch({
				threadId,
				projectId: coding.project_id,
				title: conversation?.title || text.slice(0, 60),
				modelSelection: modelSelection(
					coding.provider_instance_id,
					coding.model,
					parseStoredEffort(coding.effort)
				),
				runtimeMode: coding.runtime_mode,
				workspaceStrategy:
					coding.workspace_mode === 'worktree'
						? { type: 'worktree', baseRef: coding.base_branch ?? 'main' }
						: { type: 'root' },
				message: { id: message.id, text, attachments }
			});
		} else {
			await follower.sendMessage({ id: message.id, text, attachments });
		}
	} catch (e) {
		const firstLaunch = !coding.thread_id;
		// The launch may have reached T3 with only the response lost (e.g. a
		// timeout). Relaunching can't count on T3 deduping (each launch sends a new
		// commandId), so check: if the thread exists, treat it as launched.
		if (firstLaunch && (await threadExistsRemotely(env, threadId))) {
			log.warn('Coding thread launch reported an error but the thread exists', {
				conversationId: coding.conversation_id,
				error: e instanceof Error ? e.message : String(e)
			});
			void follower.follow();
			return;
		}
		follower.failTurn();
		const error = asTaskError(e, 'Could not start the coding agent');
		updateCodingConversation(db, coding.conversation_id, {
			lastError: error.message,
			// No thread on T3: forget its id so the next message launches again.
			...(firstLaunch ? { threadId: null, status: 'failed' as const } : {})
		});
		publishServerEvent(userId, {
			type: 'coding.task.updated',
			conversationId: coding.conversation_id
		});
		// Without a thread there is nothing to follow; an existing thread is
		// followed so the follower syncs and later stops on idle or gives up.
		if (firstLaunch) follower.stop();
		else void follower.follow();
		throw error;
	}
	void follower.follow();
}

/** `threadId` as `env` lists it, or null when it isn't there. */
async function fetchRemoteThread(env: CodingEnvironmentRow, threadId: string): Promise<Rec | null> {
	const shell = rec(
		await t3HttpGet(
			env.base_url,
			decryptSecret(env.token_enc),
			'/api/orchestration/shell?omitIdleSubagents=1'
		)
	);
	return (
		[shell?.threads, shell?.archivedThreads]
			.flatMap((list) => (Array.isArray(list) ? list : []))
			.map(rec)
			.find((t) => t?.id === threadId) ?? null
	);
}

/** Whether `threadId` exists on `env`; false when that can't be determined. */
async function threadExistsRemotely(env: CodingEnvironmentRow, threadId: string): Promise<boolean> {
	try {
		return (await fetchRemoteThread(env, threadId)) !== null;
	} catch {
		return false;
	}
}

/**
 * Last request answered (or being answered) per conversation. One entry per
 * conversation; a new pending request has a new id, so it never blocks one.
 */
const respondedRequests = new Map<string, string>();

export async function respondToCodingRequest(
	userId: string,
	conversationId: string,
	input: {
		requestId: string;
		optionId?: string;
		text?: string;
		/** A multi-field secret's values, by field name. */
		values?: Record<string, string>;
	},
	db: Db = getDb()
): Promise<void> {
	const conversation = getConversation(db, userId, conversationId);
	const coding = conversation ? getCodingConversation(db, conversationId) : undefined;
	if (!coding) throw new CodingTaskError(404, 'Coding task not found');
	const pending = coding.pending_request
		? (JSON.parse(
				coding.pending_request
			) as import('$lib/coding-environments.js').CodingPendingRequest)
		: null;
	if (!pending || pending.requestId !== input.requestId) {
		throw new CodingTaskError(409, 'This request was already answered or has expired');
	}
	if (!coding.environment_id) {
		throw new CodingTaskError(409, 'The coding environment for this task was removed');
	}
	const env = requireEnvironment(db, userId, coding.environment_id);
	// A double click must not answer the same request twice: the stored
	// request only clears once T3 reports it resolved.
	if (respondedRequests.get(conversationId) === pending.requestId) {
		throw new CodingTaskError(409, 'This request was already answered or has expired');
	}
	respondedRequests.set(conversationId, pending.requestId);
	const follower = ensureFollower({
		conversationId,
		userId,
		env,
		threadId: coding.thread_id
	});
	const text = input.text?.trim() || undefined;
	try {
		if (pending.kind === 'secret') {
			// The secret goes straight to T3: never remembered, logged or shown.
			const decline = input.optionId === SECRET_DECLINE_OPTION;
			if (decline) {
				await follower.answerSecret(pending.requestId, undefined);
			} else if (pending.fields) {
				// T3 takes exactly the asked-for fields, every one filled in.
				const values: Record<string, string> = {};
				for (const field of pending.fields) {
					const value = input.values?.[field.name]?.trim();
					if (!value) throw new CodingTaskError(400, `Enter ${field.label} or decline`);
					values[field.name] = value;
				}
				await follower.answerSecret(pending.requestId, values);
			} else {
				if (!text) throw new CodingTaskError(400, 'Enter the secret or decline');
				await follower.answerSecret(pending.requestId, text);
			}
		} else if (pending.kind === 'link') {
			// Linking needs a pairing code only T3 Code collects; Chatty can only decline.
			if (input.optionId !== LINK_DECLINE_OPTION) {
				throw new CodingTaskError(400, 'Link the machine in T3 Code, or decline');
			}
			await follower.declineLink(pending.requestId);
		} else if (pending.kind === 'approval') {
			// A typed reply without a decision says what to do instead: it declines,
			// with the reply as the agent's feedback.
			const decision = input.optionId ?? (text ? codingDeclineOption(pending)?.id : undefined);
			if (!decision || !pending.options.some((o) => o.id === decision)) {
				throw new CodingTaskError(400, 'Choose one of the offered options');
			}
			// Stored before sending: T3 may report the request resolved (and the
			// timeline re-render) before the send returns. The decision itself shows
			// as the outcome; only a note is worth keeping.
			if (text) rememberAnswer(db, conversationId, pending.requestId, text);
			await follower.respond({
				requestId: pending.requestId,
				decision,
				feedback: text
			});
		} else {
			const option = pending.options.find((o) => o.id === input.optionId);
			const answer = text ?? option?.label;
			if (!answer) throw new CodingTaskError(400, 'Choose an option or type an answer');
			// Shown only once T3 reports the request resolved, so storing it first is
			// safe even if the send fails (a retry overwrites it).
			rememberAnswer(db, conversationId, pending.requestId, answer);
			await follower.respond({
				requestId: pending.requestId,
				answers: { [pending.questionId ?? 'answer']: answer }
			});
		}
	} catch (e) {
		// Not sent: let the user try again.
		if (respondedRequests.get(conversationId) === pending.requestId) {
			respondedRequests.delete(conversationId);
		}
		throw asTaskError(e, 'Could not send the answer to the coding agent');
	}
	void follower.follow();
}

/**
 * Keeps the user's words for the timeline. Best-effort: failing to store them
 * mustn't keep the answer from reaching T3.
 */
function rememberAnswer(db: Db, conversationId: string, requestId: string, answer: string): void {
	try {
		recordCodingRequestAnswer(db, conversationId, requestId, answer);
	} catch (e) {
		log.warn('Could not store the answer to a coding request', {
			conversationId,
			error: e instanceof Error ? e.message : String(e)
		});
	}
}

/**
 * Interrupts the run active on a task's thread straight on T3, for when no
 * follower here streams it (e.g. it gave up, or the server restarted).
 * Best-effort: failures are logged, never thrown.
 */
export async function interruptCodingTaskRemotely(
	userId: string,
	conversationId: string,
	db: Db = getDb()
): Promise<void> {
	try {
		const coding = getCodingConversation(db, conversationId);
		if (!coding?.thread_id || !coding.environment_id) return;
		const env = getCodingEnvironment(db, userId, coding.environment_id);
		if (!env || env.enabled !== 1) return;
		const shell = rec(
			await t3HttpGet(
				env.base_url,
				decryptSecret(env.token_enc),
				'/api/orchestration/shell?omitIdleSubagents=1'
			)
		);
		const thread = (Array.isArray(shell?.threads) ? shell.threads : [])
			.map(rec)
			.find((t) => t?.id === coding.thread_id);
		const runId = thread?.activeRunId;
		if (typeof runId !== 'string' || !runId) return;
		await withConnection(env, (conn) =>
			conn.call('orchestration.dispatchCommand', {
				type: 'run.interrupt',
				commandId: randomUUID(),
				threadId: coding.thread_id,
				runId,
				holdQueue: true
			})
		);
	} catch (e) {
		log.warn('Could not interrupt the coding agent', {
			conversationId,
			error: e instanceof Error ? e.message : String(e)
		});
	}
}

/** Re-attaches to tasks that were still working when the server stopped. */
export function resumeCodingTasks(db: Db = getDb()): void {
	for (const row of listLiveCodingConversations(db)) {
		if (!row.environment_id) continue;
		const env = getCodingEnvironment(db, row.user_id, row.environment_id);
		if (!env || env.enabled !== 1) continue;
		if (getFollower(row.conversation_id)) continue;
		void ensureFollower({
			conversationId: row.conversation_id,
			userId: row.user_id,
			env,
			threadId: row.thread_id
		}).follow();
	}
}

export interface CodingTaskSettingsInput {
	providerInstanceId?: string;
	model?: string;
	/** Null for the model's default; left out, a new model starts at its default. */
	effort?: CodingEffort | null;
	autonomy?: CodingAutonomy;
}

/**
 * Changes a task's model, effort and/or autonomy. Once the thread exists, T3 is told
 * first (`thread.model-selection.set`, `thread.runtime-mode.set`, as T3's own
 * client does) and the change is only stored when it accepted; before that the
 * stored values are what the launch uses. A run in progress keeps going; T3
 * applies the change from the next turn.
 */
export async function updateCodingTaskSettings(
	userId: string,
	conversationId: string,
	input: CodingTaskSettingsInput,
	db: Db = getDb()
): Promise<CodingConversationRow> {
	if (!getCodingConversationForUser(db, userId, conversationId)) {
		throw new CodingTaskError(404, 'Coding task not found');
	}
	if (!!input.providerInstanceId !== !!input.model) {
		throw new CodingTaskError(400, 'Choose a model and its provider together');
	}
	// Serialized with sent turns, so a launch in flight can't miss the change.
	return serializedByConversation(conversationId, async () => {
		const row = getCodingConversation(db, conversationId);
		if (!row) throw new CodingTaskError(404, 'Coding task not found');
		const providerInstanceId = input.providerInstanceId ?? row.provider_instance_id;
		const model = input.model ?? row.model;
		const runtimeMode = input.autonomy ? RUNTIME_MODES[input.autonomy] : row.runtime_mode;
		const modelChanged = providerInstanceId !== row.provider_instance_id || model !== row.model;
		const currentEffort = parseStoredEffort(row.effort);
		// Effort levels belong to a model, so another model doesn't inherit the old one's.
		const effort = input.effort !== undefined ? input.effort : modelChanged ? null : currentEffort;
		const selectionChanged =
			modelChanged || effort?.id !== currentEffort?.id || effort?.value !== currentEffort?.value;
		const runtimeChanged = runtimeMode !== row.runtime_mode;
		if (!selectionChanged && !runtimeChanged) return row;

		if (row.thread_id) {
			if (!row.environment_id) {
				throw new CodingTaskError(409, 'The coding environment for this task was removed');
			}
			const env = requireEnvironment(db, userId, row.environment_id);
			const threadId = row.thread_id;
			try {
				// The command replaces every option: keep the ones set on T3 (fast mode,
				// context window) when only the effort changes.
				const remote =
					selectionChanged && !modelChanged
						? rec((await fetchRemoteThread(env, threadId))?.modelSelection)
						: null;
				const otherOptions =
					remote?.instanceId === providerInstanceId && remote.model === model
						? remote.options
						: undefined;
				await withConnection(env, async (conn) => {
					if (selectionChanged) {
						await conn.call('orchestration.dispatchCommand', {
							type: 'thread.model-selection.set',
							commandId: randomUUID(),
							threadId,
							modelSelection: modelSelection(providerInstanceId, model, effort, otherOptions)
						});
						// Stored as soon as T3 took it, even if the runtime mode fails next.
						updateCodingConversation(db, conversationId, { providerInstanceId, model, effort });
					}
					if (runtimeChanged) {
						await conn.call('orchestration.dispatchCommand', {
							type: 'thread.runtime-mode.set',
							commandId: randomUUID(),
							threadId,
							runtimeMode
						});
					}
				});
			} catch (e) {
				publishServerEvent(userId, { type: 'coding.task.updated', conversationId });
				throw asTaskError(e, 'Could not change the coding agent settings');
			}
		}
		const updated = updateCodingConversation(db, conversationId, {
			providerInstanceId,
			model,
			effort,
			runtimeMode
		})!;
		publishServerEvent(userId, { type: 'coding.task.updated', conversationId });
		return updated;
	});
}

/**
 * Archives a deleted task's thread on T3, so it leaves T3's thread list too
 * (Chatty already won't import it again). Best-effort: failures are logged,
 * never thrown.
 */
export async function archiveCodingThread(
	userId: string,
	conversationId: string,
	db: Db = getDb()
): Promise<void> {
	const coding = getCodingConversation(db, conversationId);
	if (!coding?.thread_id || !coding.environment_id) return;
	const env = getCodingEnvironment(db, userId, coding.environment_id);
	if (!env || env.enabled !== 1) return;
	try {
		await withConnection(env, (conn) =>
			conn.call('orchestration.dispatchCommand', {
				type: 'thread.archive',
				commandId: randomUUID(),
				threadId: coding.thread_id
			})
		);
	} catch (e) {
		log.warn('Could not archive the coding thread on T3', {
			conversationId,
			error: e instanceof Error ? e.message : String(e)
		});
	}
}
