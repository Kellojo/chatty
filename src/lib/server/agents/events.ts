import {
	AGENT_EVENT_NAMES,
	type AgentEventName,
	type AgentTriggerConfig,
	type ServerEvent
} from '$lib/types.js';
import { getDb, type Db } from '../db/index.js';
import {
	getAgentRun,
	hasRunningAgentRun,
	isAgentRunConversation,
	listRunningAgentIds
} from '../db/repo/agent-runs.js';
import {
	getAgent,
	incrementAgentEventCounter,
	listEventAgents,
	listOverridesForAgent,
	type AgentRow
} from '../db/repo/agents.js';
import { subscribeAllServerEvents } from '../events/bus.js';
import { createLogger } from '../logger.js';
import { settledChatCheck } from '../privacy/chat-check.js';
import { isPrivateContext } from '../privacy/policy.js';
import {
	CLEANUP_EVENT_INSTRUCTIONS,
	isBuiltinMemoryAgent,
	MEMORY_CLEANUP_AGENT,
	MEMORY_EXTRACTION_AGENT
} from './builtin.js';
import { settleCodingAgentRun } from './coding-runs.js';
import { isMemoryRunActive, onMemoryRunSettled } from './memory-runs.js';

const log = createLogger('agents');

type RunFn = (agentId: string, userId: string, instructions: string) => Promise<unknown>;

interface Occurrence {
	event: AgentEventName;
	count: number;
	payloadJson: string;
	/** From a private conversation or run: only private agents may get it. */
	private: boolean;
}

interface Pending {
	occurrences: Occurrence[];
	dropped: number;
}

// Events that arrive while their agent is busy are queued and handed to one
// follow-up run when it finishes, instead of being dropped. Bounded per
// agent+user so a noisy event source can't grow without limit.
const MAX_PENDING = 20;

// Loop guard: an agent whose runs keep producing the events it listens to
// (directly or via another agent) is capped at this many event triggers per
// user per window; further occurrences are dropped.
const MAX_TRIGGERS_PER_WINDOW = 10;
const TRIGGER_WINDOW_MS = 60_000;
/** `${agentId}:${userId}` → recent trigger timestamps. */
const recentTriggers = new Map<string, number[]>();

function overTriggerLimit(agentId: string, userId: string, now = Date.now()): boolean {
	const key = `${agentId}:${userId}`;
	const times = (recentTriggers.get(key) ?? []).filter((t) => t > now - TRIGGER_WINDOW_MS);
	if (times.length >= MAX_TRIGGERS_PER_WINDOW) {
		recentTriggers.set(key, times);
		return true;
	}
	times.push(now);
	recentTriggers.set(key, times);
	// Keep the map bounded by the agents active in the last window.
	if (recentTriggers.size > 1000) {
		for (const [k, ts] of recentTriggers) {
			if (!ts.some((t) => t > now - TRIGGER_WINDOW_MS)) recentTriggers.delete(k);
		}
	}
	return false;
}

/** True when the event was caused by a run of this same agent (e.g. its own memory write). */
function fromOwnRun(db: Db, agentId: string, payload: Record<string, unknown>): boolean {
	const runId = payload.agentRunId;
	return typeof runId === 'string' && getAgentRun(db, runId)?.agent_id === agentId;
}

/** Agents with a run being started or running from this dispatcher. */
const dispatching = new Set<string>();
/** agentId → userId → occurrences waiting for the agent to become free. */
const pending = new Map<string, Map<string, Pending>>();

const defaultRun: RunFn = (agentId, userId, instructions) =>
	import('./runner.js')
		.then((m) => m.startAgentRun({ agentId, trigger: 'event', userId, instructions }))
		.then((s) => s.done);

function enabledFor(db: Db, agent: AgentRow, userId: string): boolean {
	if (agent.user_id !== null) return agent.user_id === userId && agent.enabled === 1;
	return listOverridesForAgent(db, agent.id).get(userId) ?? agent.enabled === 1;
}

function parseTriggerConfig(agent: AgentRow): AgentTriggerConfig {
	try {
		return JSON.parse(agent.trigger_config) as AgentTriggerConfig;
	} catch {
		return {};
	}
}

function describeOccurrence(o: Occurrence): string {
	return `"${o.event}" (occurrence #${o.count}). Payload: ${o.payloadJson}`;
}

/**
 * Coding agents ignore events about conversations that agent runs created
 * (their own tasks included): a coding agent on `coding.thread.finished` or
 * `chat.created` would otherwise trigger itself, or another coding agent, in
 * an endless, costly loop.
 */
function fromAgentRun(db: Db, payload: Record<string, unknown>): boolean {
	const conversationId = payload.conversationId;
	return typeof conversationId === 'string' && isAgentRunConversation(db, conversationId);
}

/**
 * No agent reacts to events from conversations that exist for agent runs:
 * hidden run transcripts and the chats Chatty dispatches for runs (replies in
 * them included). Otherwise an agent on `chat.*` events would trigger itself or
 * another agent in a loop. Coding agents additionally skip coding run chats
 * (`fromAgentRun`), which are ordinary user chats for everyone else.
 */
function fromRunConversation(db: Db, payload: Record<string, unknown>): boolean {
	const conversationId = payload.conversationId;
	if (typeof conversationId !== 'string') return false;
	return (
		db
			.prepare(
				`SELECT 1 FROM conversations WHERE id = ? AND (kind = 'agent-run' OR origin = 'dispatch')`
			)
			.get(conversationId) !== undefined
	);
}

/**
 * The event comes from a private conversation or a private agent's run, or is
 * about a private memory note (`private: true`). Only private agents (which
 * only use trusted models) react to it: the event itself carries ids or a
 * note path only, but the agent may read what it points at.
 */
function fromPrivateContext(db: Db, payload: Record<string, unknown>): boolean {
	// A private memory note's change: its path alone can say what it is about.
	if (payload.private === true) return true;
	const conversationId = typeof payload.conversationId === 'string' ? payload.conversationId : null;
	const agentRunId = typeof payload.agentRunId === 'string' ? payload.agentRunId : null;
	if (!conversationId && !agentRunId) return false;
	return isPrivateContext(db, { tainted: false, conversationId, agentRunId });
}

/**
 * What a built-in memory agent (not private, but with a private pass on a
 * trusted model) gets of a private memory change: that one happened, so its
 * "every Nth change" trigger still counts it, but not which note or run.
 */
function redactedMemoryChange(payload: Record<string, unknown>): Record<string, unknown> {
	const { scope, action } = payload;
	return { scope, action, private: true };
}

export function buildEventInstructions(
	triggerConfig: AgentTriggerConfig,
	occurrences: Occurrence[],
	dropped = 0
): string {
	if (occurrences.length === 1 && dropped === 0) {
		const [o] = occurrences;
		return triggerConfig.instructions
			? `${triggerConfig.instructions}\n\nTriggering event: ${describeOccurrence(o)}`
			: `The event "${o.event}" just occurred (occurrence #${o.count}). Payload: ${o.payloadJson}. Act on it according to your role.`;
	}
	const list = occurrences.map((o) => `- ${describeOccurrence(o)}`).join('\n');
	const note = dropped > 0 ? `\n(${dropped} earlier occurrence(s) were dropped.)` : '';
	return triggerConfig.instructions
		? `${triggerConfig.instructions}\n\nTriggering events:\n${list}${note}`
		: `These events occurred:\n${list}${note}\nAct on them according to your role.`;
}

function isBusy(db: Db, agentId: string): boolean {
	return dispatching.has(agentId) || listRunningAgentIds(db, [agentId]).length > 0;
}

function isBuiltinCleanup(agent: Pick<AgentRow, 'user_id' | 'name'>): boolean {
	return agent.user_id === null && agent.name === MEMORY_CLEANUP_AGENT;
}

export function builtinAgentId(db: Db, name: string): string | undefined {
	const row = db.prepare('SELECT id FROM agents WHERE name = ? AND user_id IS NULL').get(name) as
		{ id: string } | undefined;
	return row?.id;
}

/** The other agent's run for this user is in progress (any pass, any starter). */
function memoryRunInProgress(db: Db, agentId: string, userId: string): boolean {
	return hasRunningAgentRun(db, agentId, userId) || isMemoryRunActive(agentId, userId);
}

/**
 * The built-in memory agents don't work on one user's bundle at the same
 * time; an agent that has to wait gets its events queued, and they run once
 * the other is done. Extraction goes first:
 * - cleanup waits while extraction runs or has events queued for the user, so
 *   it tidies what extraction wrote (and extraction's writes are what trigger
 *   cleanup) instead of a bundle that is still being written;
 * - extraction waits only while a cleanup run is in progress, not for its
 *   privacy sweep afterwards (which `dispatching` still covers) and never for
 *   queued cleanup events, so the two can't wait on each other.
 */
function waitingOnOther(db: Db, agent: AgentRow, userId: string): boolean {
	if (agent.user_id !== null) return false;
	if (agent.name === MEMORY_CLEANUP_AGENT) {
		const extraction = builtinAgentId(db, MEMORY_EXTRACTION_AGENT);
		return (
			!!extraction &&
			(dispatching.has(extraction) ||
				memoryRunInProgress(db, extraction, userId) ||
				pending.get(extraction)?.has(userId) === true)
		);
	}
	if (agent.name === MEMORY_EXTRACTION_AGENT) {
		const cleanup = builtinAgentId(db, MEMORY_CLEANUP_AGENT);
		return !!cleanup && memoryRunInProgress(db, cleanup, userId);
	}
	return false;
}

/**
 * The built-in cleanup reviews the bundle rather than single changes: one
 * fixed text instead of every Nth event's payload, which would also put a note
 * path into the instructions both of its passes (public and private) get.
 */
function instructionsFor(agent: AgentRow, occurrences: Occurrence[], dropped = 0): string {
	if (isBuiltinCleanup(agent)) return CLEANUP_EVENT_INSTRUCTIONS;
	return buildEventInstructions(parseTriggerConfig(agent), occurrences, dropped);
}

function enqueue(agentId: string, userId: string, occurrence: Occurrence): void {
	let byUser = pending.get(agentId);
	if (!byUser) pending.set(agentId, (byUser = new Map()));
	let entry = byUser.get(userId);
	if (!entry) byUser.set(userId, (entry = { occurrences: [], dropped: 0 }));
	entry.occurrences.push(occurrence);
	if (entry.occurrences.length > MAX_PENDING) {
		entry.occurrences.shift();
		entry.dropped++;
	}
}

// Claims the agent synchronously, before any await, so two events in the same
// tick can't both start a run. The run itself isn't awaited: one long run must
// not hold up dispatch to other agents.
function dispatch(db: Db, agentId: string, userId: string, instructions: string, run: RunFn): void {
	dispatching.add(agentId);
	let started: Promise<unknown>;
	try {
		started = run(agentId, userId, instructions);
	} catch (e) {
		started = Promise.reject(e);
	}
	void started
		.catch((e) =>
			log.error(`Event run of agent ${agentId} failed`, {
				agentId,
				error: e instanceof Error ? e.message : String(e)
			})
		)
		.finally(() => {
			dispatching.delete(agentId);
			drainPending(db, run);
		});
}

/**
 * Gives every agent with queued events a chance to run (one finished run can
 * unblock several). Memory extraction drains first, so cleanup's follow-up
 * waits for what it writes.
 */
function drainPending(db: Db, run: RunFn): void {
	const extraction = builtinAgentId(db, MEMORY_EXTRACTION_AGENT);
	const ids = [...pending.keys()].sort(
		(a, b) => Number(b === extraction) - Number(a === extraction)
	);
	for (const agentId of ids) drainAgent(agentId, db, run);
}

/** Starts a follow-up run for queued events once the agent is free. */
export function drainAgent(agentId: string, db: Db = getDb(), run: RunFn = defaultRun): void {
	try {
		const byUser = pending.get(agentId);
		if (!byUser || isBusy(db, agentId)) return;
		const agent = getAgent(db, agentId);
		// Users whose events must keep waiting stay queued; the first other one runs.
		const next = [...byUser.entries()].find(
			([userId]) => !agent || !waitingOnOther(db, agent, userId)
		);
		if (!next) return;
		const [userId, entry] = next;
		byUser.delete(userId);
		if (byUser.size === 0) pending.delete(agentId);
		// The agent may have been deleted, disabled or retargeted meanwhile.
		if (!agent || agent.trigger_type !== 'event' || !enabledFor(db, agent, userId)) {
			drainAgent(agentId, db, run);
			return;
		}
		// …or made public: private events queued for it are dropped.
		const occurrences =
			agent.private === 1 ? entry.occurrences : entry.occurrences.filter((o) => !o.private);
		if (occurrences.length === 0) {
			drainAgent(agentId, db, run);
			return;
		}
		dispatch(db, agentId, userId, instructionsFor(agent, occurrences, entry.dropped), run);
	} catch (e) {
		log.error(`Failed to drain queued events for agent ${agentId}`, {
			agentId,
			error: e instanceof Error ? e.message : String(e)
		});
	}
}

export async function emitAgentEvent(
	event: AgentEventName,
	userId: string,
	payload: Record<string, unknown>,
	db: Db = getDb(),
	runFn?: RunFn
): Promise<void> {
	try {
		const run = runFn ?? defaultRun;
		// A chat's automatic privacy check may still be deciding whether it is private.
		if (typeof payload.conversationId === 'string') {
			await settledChatCheck(payload.conversationId);
		}
		if (fromRunConversation(db, payload)) return;
		const isPrivate = fromPrivateContext(db, payload);
		for (const agent of listEventAgents(db, event)) {
			try {
				if (!enabledFor(db, agent, userId)) continue;
				// Private events reach private agents only; built-in memory agents get
				// private memory changes with their note and run left out.
				const redact =
					isPrivate &&
					agent.private !== 1 &&
					event === 'memory.changed' &&
					isBuiltinMemoryAgent(agent);
				if (isPrivate && agent.private !== 1 && !redact) continue;
				if (agent.coding_target && fromAgentRun(db, payload)) continue;
				if (fromOwnRun(db, agent.id, payload)) continue;
				// Privacy-only writes (the sweep after each cleanup run, privacy
				// toggles) leave cleanup nothing to tidy; counting them would let
				// cleanup trigger itself. Read from the payload before redaction.
				if (isBuiltinCleanup(agent) && payload.origin === 'privacy') continue;
				const count = incrementAgentEventCounter(db, agent.id, userId, event);
				const triggerConfig = parseTriggerConfig(agent);
				const rawEvery = triggerConfig.every;
				const every =
					typeof rawEvery === 'number' && Number.isFinite(rawEvery)
						? Math.max(1, Math.trunc(rawEvery))
						: 1;
				if (count % every !== 0) continue;
				if (overTriggerLimit(agent.id, userId)) {
					log.warn(`Agent ${agent.id} hit its event trigger limit; dropping "${event}"`, {
						agentId: agent.id,
						event
					});
					continue;
				}
				const occurrence: Occurrence = {
					event,
					count,
					payloadJson: JSON.stringify(redact ? redactedMemoryChange(payload) : payload),
					private: isPrivate && !redact
				};
				const queued = pending.get(agent.id)?.get(userId);
				if (isBusy(db, agent.id) || queued || waitingOnOther(db, agent, userId)) {
					// Keep order: anything already queued for this user goes first.
					enqueue(agent.id, userId, occurrence);
					drainAgent(agent.id, db, run);
					continue;
				}
				dispatch(db, agent.id, userId, instructionsFor(agent, [occurrence]), run);
			} catch (e) {
				log.error(`Event run of agent ${agent.id} failed`, {
					agentId: agent.id,
					event,
					error: e instanceof Error ? e.message : String(e)
				});
			}
		}
	} catch (e) {
		log.error(`Failed to emit agent event ${event}`, {
			event,
			error: e instanceof Error ? e.message : String(e)
		});
	}
}

/**
 * Asks the built-in memory cleanup to review one user's bundle now, outside
 * its "every Nth memory change" trigger (e.g. to tidy a legacy layout). It
 * goes through the same queue as event runs, so it waits for extraction and
 * never overlaps another memory run for the user. False when nothing was
 * started or queued: the agent is missing, disabled for the user, or over its
 * trigger limit.
 */
export function requestMemoryCleanup(
	db: Db,
	userId: string,
	reason: string,
	run: RunFn = defaultRun
): boolean {
	try {
		const agentId = builtinAgentId(db, MEMORY_CLEANUP_AGENT);
		const agent = agentId ? getAgent(db, agentId) : undefined;
		if (!agent || agent.trigger_type !== 'event' || !enabledFor(db, agent, userId)) return false;
		// Last: it records a trigger, so nothing refused above spends one.
		if (overTriggerLimit(agent.id, userId)) return false;
		// Not counted toward `every`: the request stands on its own.
		const occurrence: Occurrence = {
			event: 'memory.changed',
			count: 0,
			payloadJson: JSON.stringify({ reason }),
			private: false
		};
		const queued = pending.get(agent.id)?.get(userId);
		if (isBusy(db, agent.id) || queued || waitingOnOther(db, agent, userId)) {
			enqueue(agent.id, userId, occurrence);
			drainAgent(agent.id, db, run);
			return true;
		}
		dispatch(db, agent.id, userId, instructionsFor(agent, [occurrence]), run);
		return true;
	} catch (e) {
		log.error('Failed to request a memory cleanup', {
			userId,
			error: e instanceof Error ? e.message : String(e)
		});
		return false;
	}
}

export function handleServerEvent(
	userId: string,
	event: ServerEvent,
	db: Db = getDb(),
	runFn?: RunFn
): void {
	// Runs started elsewhere (schedule, manual, HTTP) also block event runs;
	// their completion is the signal to process what queued up meanwhile.
	if (event.type === 'agent.run.finished') {
		if (pending.size > 0) drainPending(db, runFn ?? defaultRun);
		return;
	}
	// Settle a coding agent's run before other agents react to its thread ending.
	if (event.type === 'coding.thread.finished') settleCodingAgentRun(event, db);
	if (!(AGENT_EVENT_NAMES as readonly string[]).includes(event.type)) return;
	const { type, ...payload } = event;
	void emitAgentEvent(type as AgentEventName, userId, payload, db, runFn);
}

export function startAgentEventDispatcher(): void {
	const globalFlag = globalThis as { __agentEventDispatcherStarted?: boolean };
	if (globalFlag.__agentEventDispatcherStarted) return;
	globalFlag.__agentEventDispatcherStarted = true;
	subscribeAllServerEvents((userId, event) => handleServerEvent(userId, event));
	// A memory run's last `agent.run.finished` comes before its run is done
	// (and before cleanup's sweep), so events waiting on it drain from here too.
	onMemoryRunSettled(() => {
		if (pending.size > 0) drainPending(getDb(), defaultRun);
	});
}
