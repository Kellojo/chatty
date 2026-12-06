import type { Privacy, Trust } from '../privacy/policy.js';
import path from 'node:path';
import type { Tool } from 'ai';
import type { ToolInfo } from '$lib/types.js';
import { config } from '../config.js';
import { getDb } from '../db/index.js';
import {
	isMcpServerVisibleTo,
	listEnabledMcpServers,
	type McpServerRow
} from '../db/repo/mcp-servers.js';
import { recordMcpToolCall } from '../db/repo/mcp-tool-usage.js';
import { createLogger } from '../logger.js';
import type { ListToolsResult } from '@ai-sdk/mcp';
import {
	connectServer,
	listServerToolDefinitions,
	type McpToolSet,
	type ServerConnection
} from '../mcp/clientManager.js';
import { McpSignInRequiredError } from '../mcp/oauth.js';
import { acquireMcpServer, cachedMcpTools, type McpLease } from '../mcp/pool.js';
import type { CallerContext } from '../mcp/types.js';
import { reportPrivate, seesPrivate } from '../mcp/servers/private-items.js';
import { isWebSearchConfigured, placeProviders } from '../websearch/service.js';
import { pickDeferredTools, SEARCH_TOOLS_NAME, type ToolCatalog } from './toolSearch.js';
import { wrapMcpTools, type McpToolCallOutcome } from './wrap.js';

const log = createLogger('tools');

export interface BuildToolsInput {
	userId: string;
	memoryEnabled: boolean;
	workspaceDir?: string | null;
	agentAllowlist?: string[];
	/** Tools left out whatever the allowlist says (a subagent can't start subagents). */
	excludeTools?: readonly string[];
	author?: string;
	conversationId?: string | null;
	agentRunId?: string | null;
	/** The user message the turn answers (recorded with skill invocations). */
	messageId?: string | null;
	/** Run builtins with this role instead of the user's (e.g. never admin). */
	role?: string;
	/** Only these servers' tools (default: every enabled server). */
	servers?: McpServerRow[];
	/** Sees every finished tool call, after it was counted towards the server's usage. */
	onToolCall?: (row: McpServerRow, outcome: McpToolCallOutcome) => void;
	/** The turn's privacy, shared with its tools (see CallerContext.privacy). */
	privacy?: Privacy;
	/** Whether the turn may be handed private items (see CallerContext.trust). */
	trust?: Trust;
	/** See CallerContext.privateOnly. */
	privateOnly?: boolean;
	/**
	 * Also list private servers' tools to an untrusted caller: only for tool
	 * pickers, which never run them (a call still refuses without a trusted turn).
	 */
	listing?: boolean;
}

export interface BuiltTools extends ToolCatalog {
	close: () => Promise<void>;
}

export async function buildTools(input: BuildToolsInput): Promise<BuiltTools> {
	const db = getDb();
	const user = db.prepare('SELECT role FROM "user" WHERE id = ?').get(input.userId) as
		{ role: string } | undefined;
	const ctx: CallerContext = {
		userId: input.userId,
		role: input.role ?? user?.role ?? 'user',
		workspaceDir: input.workspaceDir ?? null,
		documentsDir: path.join(path.resolve(config.DOCUMENTS_VOLUME), input.userId),
		author: input.author,
		conversationId: input.conversationId,
		agentRunId: input.agentRunId,
		messageId: input.messageId,
		privacy: input.privacy,
		trust: input.trust,
		privateOnly: input.privateOnly
	};
	const rows = (input.servers ?? listEnabledMcpServers(db, input.userId)).filter(
		(row) =>
			// Another user's personal server is never offered, even when handed in.
			isMcpServerVisibleTo(row, input.userId) &&
			// A private server's tools return private data: trusted turns only.
			(row.private !== 1 || input.listing === true || seesPrivate(ctx)) &&
			(input.memoryEnabled || row.name !== 'memory') &&
			// web_search and search_places are only offered once a provider for one is set up.
			(row.builtin !== 1 ||
				row.name !== 'websearch' ||
				isWebSearchConfigured(db) ||
				placeProviders(db).length > 0)
	);
	const tools: Record<string, Tool> = {};
	const toolToServer: Record<string, string> = {};
	const closers: Array<() => Promise<void>> = [];
	const results = await Promise.allSettled(
		rows.map((row) =>
			row.transport === 'builtin' ? openBuiltin(row, ctx) : openPooled(row, ctx.userId)
		)
	);
	for (let i = 0; i < rows.length; i++) {
		const row = rows[i];
		const result = results[i];
		if (result.status === 'rejected') {
			// Not signed in to an OAuth server is a normal state for a user, not a fault.
			if (result.reason instanceof McpSignInRequiredError) continue;
			log.warn(`MCP server ${row.name} unavailable:`, {
				error: result.reason instanceof Error ? result.reason.message : String(result.reason)
			});
			continue;
		}
		closers.push(result.value.close);
		const set = wrapMcpTools(result.value.tools, row.name, {
			// Taints the turn (its chat becomes private) before anything the server
			// returns reaches the model; throws for a caller that can't record it.
			beforeCall:
				row.private === 1
					? () => reportPrivate(ctx, `the private MCP server "${row.name}"`)
					: undefined,
			onError: result.value.onError,
			onCall: (outcome) => {
				trackCall(row, ctx.userId, outcome);
				input.onToolCall?.(row, outcome);
			}
		});
		for (const [name, tool] of Object.entries(set)) {
			if (tools[name] || name === SEARCH_TOOLS_NAME) {
				log.warn(`MCP tool name collision: "${name}" from ${row.name} skipped`);
				continue;
			}
			tools[name] = tool;
			toolToServer[name] = row.name;
		}
	}
	let filtered = tools;
	// An allowlist is already a hand-picked, small set: nothing is deferred.
	let deferred = new Set<string>();
	if (input.agentAllowlist) {
		filtered = {};
		for (const name of input.agentAllowlist) {
			if (tools[name]) filtered[name] = tools[name];
		}
	} else {
		const deferredServers = new Set(
			rows.filter((row) => row.load_mode === 'deferred').map((row) => row.name)
		);
		deferred = pickDeferredTools(tools, toolToServer, deferredServers);
	}
	if (input.excludeTools?.length) {
		filtered = { ...filtered };
		for (const name of input.excludeTools) {
			delete filtered[name];
			deferred.delete(name);
		}
	}
	return {
		tools: filtered,
		toolToServer,
		deferred,
		close: async () => {
			for (const closer of closers.reverse()) {
				await closer().catch(() => undefined);
			}
		}
	};
}

interface OpenedServer {
	tools: Record<string, Tool>;
	close: () => Promise<void>;
	onError?: (error: unknown) => void;
}

/**
 * Builtin servers whose tool definitions depend on settings rather than only on
 * code (websearch words and disables its tools by Settings → Services), so they
 * are listed every turn instead of from builtinDefinitions.
 */
const SETTINGS_DEPENDENT_BUILTINS = new Set(['websearch']);

/**
 * Tool definitions of builtin servers by server name. Every other builtin
 * registers the same tools whatever the caller, so one listing per process
 * serves every turn.
 */
const builtinDefinitions = new Map<string, { definitions: ListToolsResult; tools: McpToolSet }>();

/**
 * Builtin servers are bound to the caller (user, workspace, conversation), so
 * each turn gets its own in-memory pair. Once a server's tool definitions are
 * known, a turn offers them without connecting and connects on its first call
 * of one of them.
 */
async function openBuiltin(row: McpServerRow, ctx: CallerContext): Promise<OpenedServer> {
	const known = builtinDefinitions.get(row.name);
	if (!known) {
		const conn = await connectServer(row, ctx);
		try {
			const listed = await listServerToolDefinitions(conn, row);
			if (!SETTINGS_DEPENDENT_BUILTINS.has(row.name)) builtinDefinitions.set(row.name, listed);
			return { tools: listed.tools as unknown as Record<string, Tool>, close: conn.close };
		} catch (e) {
			await conn.close().catch(() => undefined);
			throw e;
		}
	}
	let closed = false;
	let pending: Promise<{ conn: ServerConnection; tools: Record<string, Tool> }> | null = null;
	const connection = () => {
		if (closed) return Promise.reject(new Error(`MCP server ${row.name} is closed`));
		pending ??= connectServer(row, ctx).then(
			(conn) => ({
				conn,
				tools: conn.client.toolsFromDefinitions(known.definitions) as unknown as Record<
					string,
					Tool
				>
			}),
			(e: unknown) => {
				pending = null;
				throw e;
			}
		);
		return pending;
	};
	const tools: Record<string, Tool> = {};
	for (const [name, listed] of Object.entries(known.tools)) {
		tools[name] = {
			...listed,
			execute: async (input: unknown, options: Parameters<NonNullable<Tool['execute']>>[1]) => {
				const current = (await connection()).tools[name];
				if (!current?.execute) throw new Error(`${row.name} no longer offers the tool ${name}`);
				return current.execute(input as never, options as never);
			}
		} as Tool;
	}
	return {
		tools,
		close: async () => {
			closed = true;
			const opened = await pending?.catch(() => null);
			await opened?.conn.close();
		}
	};
}

/** Forgets the builtin tool definitions (tests). */
export function clearBuiltinToolDefinitions(): void {
	builtinDefinitions.clear();
}

// Errors that mean the transport is gone rather than that the tool call failed.
const CONNECTION_ERROR =
	/connection closed|not connected|ECONNREFUSED|ECONNRESET|EPIPE|socket hang up|fetch failed|terminated/i;

/**
 * External servers come from the shared pool; the lease is returned when the
 * turn ends. Once a server's tool list is known, a turn offers those tools
 * without connecting, and connects on the first call of one of them. OAuth
 * servers are pooled per user, since they act as the signed-in user.
 */
async function openPooled(row: McpServerRow, userId: string): Promise<OpenedServer> {
	const cached = cachedMcpTools(row, userId);
	if (!cached) {
		const lease = await acquireMcpServer(row, userId);
		return {
			tools: lease.tools,
			close: async () => lease.release(),
			onError: (e) => {
				if (isConnectionError(e)) lease.markBroken();
			}
		};
	}
	let pending: Promise<McpLease> | null = null;
	const lease = () => {
		pending ??= acquireMcpServer(row, userId).catch((e: unknown) => {
			pending = null;
			throw e;
		});
		return pending;
	};
	const tools: Record<string, Tool> = {};
	for (const [name, listed] of Object.entries(cached)) {
		tools[name] = {
			...listed,
			execute: async (input: unknown, options: Parameters<NonNullable<Tool['execute']>>[1]) => {
				const current = (await lease()).tools[name];
				if (!current?.execute) throw new Error(`${row.name} no longer offers the tool ${name}`);
				return current.execute(input as never, options as never);
			}
		} as Tool;
	}
	return {
		tools,
		close: async () => {
			const acquired = await pending?.catch(() => null);
			acquired?.release();
		},
		onError: (e) => {
			if (isConnectionError(e))
				void pending?.then(
					(l) => l.markBroken(),
					() => undefined
				);
		}
	};
}

/** Counts a tool call towards the server's usage; tracking never fails the call. */
function trackCall(row: McpServerRow, userId: string, outcome: McpToolCallOutcome): void {
	try {
		recordMcpToolCall(getDb(), {
			serverId: row.id,
			toolName: outcome.tool,
			userId,
			ok: outcome.ok,
			durationMs: outcome.durationMs
		});
	} catch (e) {
		log.warn(`Recording usage of ${row.name}/${outcome.tool} failed:`, {
			error: e instanceof Error ? e.message : String(e)
		});
	}
}

function isConnectionError(e: unknown): boolean {
	return CONNECTION_ERROR.test(e instanceof Error ? e.message : String(e));
}

/**
 * Lists every tool currently available to the user (for pickers in the UI), sorted by server
 * then name. `includePrivate: false` leaves out private servers (the MCP gateway can't use them).
 */
export async function listToolInfo(
	userId: string,
	{ includePrivate = true }: { includePrivate?: boolean } = {}
): Promise<ToolInfo[]> {
	const built = await buildTools({ userId, memoryEnabled: true, listing: includePrivate });
	const builtin = new Set(
		listEnabledMcpServers(getDb(), userId)
			.filter((row) => row.builtin === 1)
			.map((row) => row.name)
	);
	try {
		return Object.entries(built.tools)
			.map(([name, t]) => ({
				name,
				description: typeof t.description === 'string' ? t.description : '',
				server: built.toolToServer[name] ?? '',
				builtin: builtin.has(built.toolToServer[name] ?? '')
			}))
			.sort((a, b) => a.server.localeCompare(b.server) || a.name.localeCompare(b.name));
	} finally {
		await built.close();
	}
}
