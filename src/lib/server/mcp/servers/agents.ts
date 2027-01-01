import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { AgentCodingTarget } from '$lib/coding-environments.js';
import {
	agentCodingTargetPatchSchema,
	agentCreateSchema,
	agentPatchSchema,
	prepareAgentCreate,
	prepareAgentUpdate,
	type AgentCodingTargetPatch
} from '../../agentInput.js';
import { completeAgentCodingTarget } from '../../agents/coding-target.js';
import { runsAsChats } from '../../agents/run-lifecycle.js';
import { describeRunResult, RUN_WAIT_MAX_MS, waitForRunToSettle } from '../../agents/run-result.js';
import { startAgentRun } from '../../agents/runner.js';
import { getDb, type Db } from '../../db/index.js';
import { getAgentRun, getRunningAgentRun, type AgentRunRow } from '../../db/repo/agent-runs.js';
import {
	createAgent,
	deleteAgent,
	getAgent,
	listAgentOverrides,
	listAgents,
	parseCodingTarget,
	toPublic,
	toPublicWithOverrides,
	updateAgent,
	type AgentRow
} from '../../db/repo/agents.js';
import { findModel } from '../../db/repo/models.js';
import { createLogger } from '../../logger.js';
import { callerPrivacy, isAgentRunPrivate, isPrivateContext } from '../../privacy/policy.js';
import { MAX_LAUNCH_PROMPT } from '../../t3/tasks.js';
import type { CallerContext } from '../types.js';
import { hiddenNote, reportPrivate, seesPrivate, showsHiddenNote } from './private-items.js';
import { err, text } from './shared.js';

const log = createLogger('mcp:agents');

const MODEL_FIELD_DESCRIPTIONS = {
	providerId: 'Provider id; give together with modelId',
	modelId: 'Model id; give together with providerId'
};

/** What the bare shared agent schema fields mean, for the model. */
const FIELD_DESCRIPTIONS = {
	triggerType:
		'persona: selectable in chat; schedule: runs on triggerConfig.cron; event: runs on triggerConfig.event; http: started by HTTP request; manual: started by hand or start_agent',
	triggerConfig:
		'cron (schedule), event (event), every (run on every Nth event), instructions (the task a triggered run is given)',
	systemPrompt: "The agent's role and standing instructions",
	toolAllowlist: 'Tool names the agent may use; null: all tools',
	canAsk:
		'Whether its runs may ask the user: never, approvals (only to approve actions) or any question',
	alertMode:
		'Which finished runs notify the user. decides (default): the agent does, so say in systemPrompt when to alert; every: each run; problems: none. Failures and questions always notify',
	private:
		'Private agent: its runs and results are private data. Needs a model trusted with private data'
};

/**
 * Where a coding agent runs. Everything but the two ids has a default.
 * Built on call: agentInput imports this module back, through the scheduler.
 */
function codingTargetSchema() {
	const targetFields = agentCodingTargetPatchSchema.shape;
	return agentCodingTargetPatchSchema
		.extend({
			environmentId: targetFields.environmentId.describe(
				'From list_coding_projects; a wrong id is answered with the valid ones, as for all ids here'
			),
			projectId: targetFields.projectId.describe('From list_coding_projects'),
			model: targetFields.model.describe("Coding model slug; default: the user's"),
			providerInstanceId: targetFields.providerInstanceId.describe(
				'Only needed when several accounts offer the model'
			),
			effort: targetFields.effort.describe("Reasoning effort level; null: the model's default"),
			autonomy: targetFields.autonomy.describe(
				"supervised: asks before commands and edits; auto-edits: asks before commands; auto: asks before risky actions; full-access: never asks, only when the user wants that. Default: the project's"
			),
			workspaceMode: targetFields.workspaceMode.describe(
				'worktree: each run gets its own branch and folder; local: the project checkout'
			),
			baseBranch: targetFields.baseBranch.describe('Branch worktrees start from')
		})
		.nullable()
		.optional();
}

const CODING_TARGET_DESCRIPTION =
	'Makes it a coding agent: each run is a coding task in this project, with systemPrompt as the task. Only when the user asks for one. Providers, tools, skills, maxSteps and canAsk then have no effect; it cannot be a persona or private';

/** Card instructions, given once (create_agent); get/update_agent point at them. */
const CARD_HINT = 'Agent card: ```openui `root = Col([Agent(@Tool("create_agent"))])`.';
const sameCard = (name: string) =>
	`Returns the same JSON as create_agent (Agent card: \`Agent(@Tool("${name}"))\`).`;

export const PRIVATE_RUN_NOTE = 'Run finished. The result is private, open it in Chatty.';

/**
 * A run as start_agent / get_agent_run return it (the chat's agent run row
 * reads this). A private run's reply and question are private data: a caller
 * that may see it is tainted by them, any other gets only the run's id and
 * status.
 */
function runResult(ctx: CallerContext, db: Db, run: AgentRunRow, agent: AgentRow) {
	const described = describeRunResult(
		db,
		run,
		{ id: agent.id, name: agent.name },
		{ visible: runsAsChats(agent) }
	);
	if (isAgentRunPrivate(db, run.id)) {
		if (!seesPrivate(ctx)) {
			return text(
				JSON.stringify({
					run: { id: run.id, agentId: run.agent_id, status: run.status },
					agent: described.agent,
					runPath: described.runPath,
					private: true,
					result: null,
					note:
						run.status === 'running'
							? 'The run is still working. Its result is private, open it in Chatty.'
							: PRIVATE_RUN_NOTE
				})
			);
		}
		if (described.result || described.question || run.error) {
			reportPrivate(ctx, "a private agent's result");
		}
		return text(JSON.stringify({ ...described, private: true }));
	}
	return text(JSON.stringify(described));
}

/** The public agent plus its model's display name, which the Agent card shows. */
function agentResult(db: Db, row: AgentRow) {
	const agent = toPublic(row);
	const model =
		agent.providerId && agent.modelId ? findModel(db, agent.providerId, agent.modelId) : undefined;
	return text(JSON.stringify({ ...agent, modelName: model?.display_name ?? null }));
}

/** Agent fields that carry text a chat wrote (and so may carry its private data). */
const CONTENT_FIELDS = ['name', 'description', 'systemPrompt', 'triggerConfig'] as const;

/**
 * Why this caller may not write a coding agent, or null. Its task becomes work
 * in the user's repositories, so it takes a chat with the user: an unattended
 * run acts on whatever it reads. Private data can't go to a coding agent.
 */
function codingWriteError(ctx: CallerContext, fromPrivate: boolean): string | null {
	if (ctx.agentRunId) return 'coding agents can only be created or changed in a chat with the user';
	if (fromPrivate) {
		return 'a private chat cannot write into a coding agent: it runs outside Chatty and cannot be private';
	}
	return null;
}

/** Checks a coding target against its environment; the failure is for the model to read. */
async function completeTarget(
	db: Db,
	userId: string,
	patch: AgentCodingTargetPatch,
	existing: AgentCodingTarget | null
): Promise<{ target: AgentCodingTarget } | { error: string }> {
	try {
		return { target: await completeAgentCodingTarget(userId, patch, existing, db) };
	} catch (e) {
		return { error: e instanceof Error ? e.message : 'could not check the coding target' };
	}
}

/**
 * A private agent's name, description, prompt and instructions are private
 * data (its name can say what it is about): a caller that may not see private
 * items doesn't learn the agent exists, as for private chats and notes.
 */
function hiddenFrom(ctx: CallerContext, agent: AgentRow): boolean {
	return agent.private === 1 && !seesPrivate(ctx);
}

export function createAgentsServer(ctx: CallerContext): McpServer {
	const server = new McpServer({ name: 'ai-chat-agents', version: '0.1.0' });

	server.registerTool(
		'list_agents',
		{
			description: "List the user's agents (including built-in ones) with their trigger and status."
		},
		async () => {
			const db = getDb();
			const all = listAgents(db, ctx.userId);
			const rows = all.filter((r) => !hiddenFrom(ctx, r));
			if (rows.some((r) => r.private === 1)) reportPrivate(ctx, 'a private agent');
			// Built-in agents can be switched off per user; report what the user sees.
			const overrides = listAgentOverrides(db, ctx.userId);
			log.info('list_agents', { userId: ctx.userId, count: rows.length });
			const json = JSON.stringify(
				rows.map((r) => {
					const pub = toPublicWithOverrides(r, overrides);
					return {
						id: pub.id,
						name: pub.name,
						description: pub.description,
						triggerType: pub.triggerType,
						triggerConfig: pub.triggerConfig,
						enabled: pub.enabled,
						private: pub.private,
						alertMode: pub.alertMode,
						builtin: r.user_id === null,
						coding: r.coding_target !== null,
						codingProject: pub.codingTarget?.projectTitle,
						lastRunAt: pub.lastRunAt,
						nextRunAt: pub.nextRunAt
					};
				})
			);
			return text(
				showsHiddenNote(ctx, () => all.length > rows.length)
					? `${json}
${hiddenNote()}`
					: json
			);
		}
	);

	server.registerTool(
		'get_agent',
		{
			description: `Get an agent's full configuration. ${sameCard('get_agent')}`,
			inputSchema: { agentId: z.string() }
		},
		async ({ agentId }) => {
			const db = getDb();
			const agent = getAgent(db, agentId);
			if (
				!agent ||
				(agent.user_id !== ctx.userId && agent.user_id !== null) ||
				hiddenFrom(ctx, agent)
			) {
				log.warn('get_agent not found', { userId: ctx.userId, agentId });
				return err('agent not found');
			}
			if (agent.private === 1) reportPrivate(ctx, 'a private agent');
			log.info('get_agent', { userId: ctx.userId, agentId });
			return agentResult(db, agent);
		}
	);

	server.registerTool(
		'create_agent',
		{
			description: 'Create an agent for the user. ' + CARD_HINT,
			inputSchema: {
				...agentCreateSchema.shape,
				triggerType: agentCreateSchema.shape.triggerType.describe(FIELD_DESCRIPTIONS.triggerType),
				triggerConfig: agentCreateSchema.shape.triggerConfig.describe(
					FIELD_DESCRIPTIONS.triggerConfig
				),
				systemPrompt: agentCreateSchema.shape.systemPrompt.describe(
					FIELD_DESCRIPTIONS.systemPrompt
				),
				toolAllowlist: agentCreateSchema.shape.toolAllowlist.describe(
					FIELD_DESCRIPTIONS.toolAllowlist
				),
				canAsk: agentCreateSchema.shape.canAsk.describe(FIELD_DESCRIPTIONS.canAsk),
				alertMode: agentCreateSchema.shape.alertMode.describe(FIELD_DESCRIPTIONS.alertMode),
				providerId: agentCreateSchema.shape.providerId.describe(
					MODEL_FIELD_DESCRIPTIONS.providerId
				),
				modelId: agentCreateSchema.shape.modelId.describe(MODEL_FIELD_DESCRIPTIONS.modelId),
				private: agentCreateSchema.shape.private.describe(FIELD_DESCRIPTIONS.private),
				codingTarget: codingTargetSchema().describe(CODING_TARGET_DESCRIPTION)
			}
		},
		async (input) => {
			const db = getDb();
			// What a private chat writes into an agent is its data: the agent is private too.
			const fromPrivate = isPrivateContext(db, callerPrivacy(ctx));
			if (input.codingTarget) {
				const refused = codingWriteError(ctx, fromPrivate);
				if (refused) return err(refused);
			}
			const prepared = prepareAgentCreate(db, fromPrivate ? { ...input, private: true } : input);
			if (!prepared.ok) return err(prepared.error);
			const completed = input.codingTarget
				? await completeTarget(db, ctx.userId, input.codingTarget, null)
				: null;
			if (completed && 'error' in completed) return err(completed.error);
			const agent = createAgent(db, ctx.userId, {
				...prepared.value,
				codingTarget: completed?.target
			});
			log.info('create_agent', {
				userId: ctx.userId,
				agentId: agent.id,
				name: input.name,
				triggerType: input.triggerType,
				coding: !!completed
			});
			return agentResult(db, agent);
		}
	);

	server.registerTool(
		'update_agent',
		{
			description: `Update one of the user's agents; only given fields change. ${sameCard('update_agent')}`,
			inputSchema: {
				agentId: z.string(),
				...agentPatchSchema.shape,
				providerId: agentPatchSchema.shape.providerId.describe(MODEL_FIELD_DESCRIPTIONS.providerId),
				modelId: agentPatchSchema.shape.modelId.describe(MODEL_FIELD_DESCRIPTIONS.modelId),
				triggerType: agentPatchSchema.shape.triggerType.describe(FIELD_DESCRIPTIONS.triggerType),
				triggerConfig: agentPatchSchema.shape.triggerConfig.describe(
					`Merged into the existing config. ${FIELD_DESCRIPTIONS.triggerConfig}`
				),
				toolAllowlist: agentPatchSchema.shape.toolAllowlist.describe(
					FIELD_DESCRIPTIONS.toolAllowlist
				),
				canAsk: agentPatchSchema.shape.canAsk.describe(FIELD_DESCRIPTIONS.canAsk),
				alertMode: agentPatchSchema.shape.alertMode.describe(FIELD_DESCRIPTIONS.alertMode),
				private: agentPatchSchema.shape.private.describe(FIELD_DESCRIPTIONS.private),
				codingTarget: codingTargetSchema().describe(
					`${CODING_TARGET_DESCRIPTION}. Merged into the saved target; null: back to a Chatty model`
				)
			}
		},
		async ({ agentId, ...patch }) => {
			const db = getDb();
			const existing = getAgent(db, agentId);
			if (
				!existing ||
				(existing.user_id !== ctx.userId && existing.user_id !== null) ||
				hiddenFrom(ctx, existing)
			) {
				log.warn('update_agent not found', { userId: ctx.userId, agentId });
				return err('agent not found');
			}
			if (existing.user_id === null) {
				log.warn('update_agent builtin attempt', { userId: ctx.userId, agentId });
				return err('built-in agents cannot be modified');
			}
			// Making it public would hand its prompt and future runs to any model:
			// only the user decides that, on the Agents page.
			if (existing.private === 1 && patch.private === false) {
				log.warn('update_agent unprivate attempt', { userId: ctx.userId, agentId });
				return err('a private agent can only be made public by the user on the Agents page');
			}
			// Text a private chat writes into a public agent is its data: the agent
			// becomes private, as memory notes written there do.
			const carriesText = CONTENT_FIELDS.some((f) => patch[f] !== undefined);
			const fromPrivate = isPrivateContext(db, callerPrivacy(ctx));
			if (existing.coding_target || patch.codingTarget) {
				const refused = codingWriteError(ctx, fromPrivate && (carriesText || !!patch.codingTarget));
				if (refused) {
					log.warn('update_agent coding agent refused', { userId: ctx.userId, agentId });
					return err(refused);
				}
			}
			const effective =
				existing.private === 0 && carriesText && fromPrivate ? { ...patch, private: true } : patch;
			const prepared = prepareAgentUpdate(db, existing, effective, { mergeTriggerConfig: true });
			if (!prepared.ok) return err(prepared.error);
			const completed = patch.codingTarget
				? await completeTarget(db, ctx.userId, patch.codingTarget, parseCodingTarget(existing))
				: null;
			if (completed && 'error' in completed) return err(completed.error);
			// The result holds its (private) prompt and instructions: taint first.
			// hiddenFrom let only a caller that sees private items get here.
			if (existing.private === 1) reportPrivate(ctx, 'a private agent');
			const updated = updateAgent(db, agentId, {
				...prepared.value,
				codingTarget: completed ? completed.target : patch.codingTarget === null ? null : undefined
			});
			// Checking the target takes a while; the agent may be gone by now.
			if (!updated) return err('agent not found');
			log.info('update_agent', { userId: ctx.userId, agentId, fields: Object.keys(patch) });
			return agentResult(db, updated);
		}
	);

	server.registerTool(
		'delete_agent',
		{
			description: "Delete one of the user's agents (built-in agents can't be deleted).",
			inputSchema: { agentId: z.string() }
		},
		async ({ agentId }) => {
			const db = getDb();
			const existing = getAgent(db, agentId);
			if (
				!existing ||
				(existing.user_id !== ctx.userId && existing.user_id !== null) ||
				hiddenFrom(ctx, existing)
			) {
				log.warn('delete_agent not found', { userId: ctx.userId, agentId });
				return err('agent not found');
			}
			if (existing.user_id === null) {
				log.warn('delete_agent builtin attempt', { userId: ctx.userId, agentId });
				return err('built-in agents cannot be deleted');
			}
			deleteAgent(db, agentId);
			log.info('delete_agent', { userId: ctx.userId, agentId });
			return text(`deleted agent ${agentId}`);
		}
	);

	server.registerTool(
		'start_agent',
		{
			description:
				"Start a run of one of the user's agents. Returns right away with the run, or with wait: true, once it finishes or asks a question, with the agent's reply as `result`.",
			inputSchema: {
				agentId: z.string(),
				instructions: z
					.string()
					.max(MAX_LAUNCH_PROMPT)
					.optional()
					.describe('What the agent should do this run; defaults to its saved instructions'),
				wait: z
					.boolean()
					.optional()
					.describe(
						`Wait up to ${RUN_WAIT_MAX_MS / 60_000} minutes for the result; use it when you need it to answer`
					)
			}
		},
		async ({ agentId, instructions, wait }, extra) => {
			const db = getDb();
			const agent = getAgent(db, agentId);
			if (
				!agent ||
				(agent.user_id !== ctx.userId && agent.user_id !== null) ||
				hiddenFrom(ctx, agent)
			) {
				log.warn('start_agent not found', { userId: ctx.userId, agentId });
				return err('agent not found');
			}
			if (agent.user_id === null) {
				log.warn('start_agent builtin attempt', { userId: ctx.userId, agentId });
				return err('built-in agents run on their own schedule and cannot be started here');
			}
			const task = instructions?.trim() || undefined;
			// Only the saved task runs, which the user can see and edit on the
			// Agents page, as for API keys.
			if (agent.coding_target && task) {
				return err('coding agents run their saved task; instructions are not accepted');
			}
			// An agent starting itself would chain runs without end.
			if (ctx.agentRunId && getAgentRun(db, ctx.agentRunId)?.agent_id === agentId) {
				log.warn('start_agent self start', { userId: ctx.userId, agentId });
				return err('an agent cannot start itself');
			}
			const running = getRunningAgentRun(db, agentId, ctx.userId);
			if (running) {
				// The run id lets the model wait on it, and the chat link to it.
				return err(
					`agent is already running (run ${running.id}); call get_agent_run with this runId and wait: true to wait for it`
				);
			}
			try {
				const { run, done } = await startAgentRun({
					agentId,
					trigger: 'manual',
					userId: ctx.userId,
					instructions: task,
					// Instructions from a private chat may carry its data: the run is private too.
					private: isPrivateContext(db, callerPrivacy(ctx))
				});
				done.catch(() => undefined);
				log.info('start_agent', { userId: ctx.userId, agentId, runId: run.id, wait: !!wait });
				const settled = wait
					? await waitForRunToSettle(db, run, {
							timeoutMs: RUN_WAIT_MAX_MS,
							signal: extra.signal
						})
					: run;
				return runResult(ctx, db, settled, agent);
			} catch (e) {
				const message = e instanceof Error ? e.message : 'failed to start agent run';
				log.warn('start_agent failed', { userId: ctx.userId, agentId, error: message });
				return err(message);
			}
		}
	);

	server.registerTool(
		'get_agent_run',
		{
			description: "Get an agent run's status and, once finished, the agent's reply as `result`.",
			inputSchema: {
				runId: z.string(),
				wait: z
					.boolean()
					.optional()
					.describe(
						`Wait up to ${RUN_WAIT_MAX_MS / 60_000} minutes for a running run to finish or ask a question`
					)
			}
		},
		async ({ runId, wait }, extra) => {
			const db = getDb();
			const run = getAgentRun(db, runId);
			const agent = run ? getAgent(db, run.agent_id) : undefined;
			if (!run || !agent || run.user_id !== ctx.userId || hiddenFrom(ctx, agent)) {
				log.warn('get_agent_run not found', { userId: ctx.userId, runId });
				return err('agent run not found');
			}
			const settled =
				wait && run.status === 'running'
					? await waitForRunToSettle(db, run, { timeoutMs: RUN_WAIT_MAX_MS, signal: extra.signal })
					: run;
			log.info('get_agent_run', { userId: ctx.userId, runId, status: settled.status });
			return runResult(ctx, db, settled, agent);
		}
	);

	return server;
}
