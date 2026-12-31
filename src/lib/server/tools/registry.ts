import type { Privacy, Trust } from '../privacy/policy.js';
import path from 'node:path';
import type { Tool } from 'ai';
import type { ToolInfo } from '$lib/types.js';
import { config } from '../config.js';
import { getDb } from '../db/index.js';
import { hasBoard } from '../boards/repo.js';
import {
	isMcpServerVisibleTo,
	listEnabledMcpServers,
	type McpServerRow
} from '../db/repo/mcp-servers.js';
import { recordMcpToolCall } from '../db/repo/mcp-tool-usage.js';
import { createLogger } from '../logger.js';
import { connectServer, listServerTools } from '../mcp/clientManager.js';
import { McpSignInRequiredError } from '../mcp/oauth.js';
import {
	acquireMcpServer,
	cachedMcpTools,
	MCP_CATALOG_TTL_MS,
	refreshMcpTools,
	type McpLease
} from '../mcp/pool.js';
import type { CallerContext } from '../mcp/types.js';
import { reportPrivate, seesPrivate } from '../mcp/servers/private-items.js';
import { isWebSearchConfigured, placeProviders } from '../websearch/service.js';
import { isBrowserConfigured } from '../browser/sessions.js';
import { getPaperlessAccount } from '../db/repo/paperless.js';
import { resolveAttachmentRefs } from './attachmentRefs.js';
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
	/** The claimed turn's abort signal (see CallerContext.signal). */
	signal?: AbortSignal;
	/**
	 * Servers whose tools an allowlist keeps even when it doesn't name them (a conversation's
	 * canvas tools: the board is part of the conversation). excludeTools still applies.
	 */
	allowlistExemptServers?: readonly string[];
	/**
	 * Offer the canvas tools without a conversation, each naming the chat whose canvas it uses
	 * (the MCP gateway: coding agents working on a coding chat's canvas).
	 */
	canvasByConversation?: boolean;
}

export interface BuiltTools extends ToolCatalog {
	/**
	 * Non-builtin servers among the offered tools: their calls accept
	 * `attachment://<id>` references (see attachmentRefs.ts).
	 */
	externalServers: string[];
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
		privateOnly: input.privateOnly,
		signal: input.signal
	};
	const paperless = getPaperlessAccount(db, input.userId);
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
				placeProviders(db).length > 0) &&
			// The browser tools need a browser server, and a chat to keep its session in.
			(row.builtin !== 1 ||
				row.name !== 'browser' ||
				(isBrowserConfigured() && (input.listing === true || !!input.conversationId))) &&
			// Everyone connects their own Paperless; its documents can be marked as private data.
			(row.builtin !== 1 ||
				row.name !== 'paperless' ||
				(paperless !== null &&
					(!paperless.private || input.listing === true || seesPrivate(ctx)))) &&
			// The canvas tools only exist for a conversation that has a canvas (or name one, see
			// canvasByConversation).
			(row.builtin !== 1 ||
				row.name !== 'board' ||
				(ctx.conversationId
					? hasBoard(db, ctx.conversationId)
					: input.canvasByConversation === true))
	);
	const tools: Record<string, Tool> = {};
	const toolToServer: Record<string, string> = {};
	const closers: Array<() => Promise<void>> = [];
	const results = await Promise.allSettled(
		rows.map((row) =>
			row.transport === 'builtin' ? openBuiltin(row, ctx) : openPooled(row, ctx.userId)
		)
	);
	// A browser MCP server the user added (e.g. Playwright MCP) uses the same tool
	// names; mixing its tools with the builtin ones would split one browser task
	// across two browsers, so theirs wins.
	const externalBrowser = rows.some((row, i) => {
		const result = results[i];
		return (
			row.builtin !== 1 &&
			result.status === 'fulfilled' &&
			Object.keys(result.value.tools).some((name) => name.startsWith('browser_'))
		);
	});
	for (let i = 0; i < rows.length; i++) {
		const row = rows[i];
		const result = results[i];
		if (externalBrowser && row.builtin === 1 && row.name === 'browser') {
			if (result.status === 'fulfilled') closers.push(result.value.close);
			continue;
		}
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
			prepareInput:
				row.transport === 'builtin'
					? undefined
					: (toolInput, tool) => prepareExternalInput(row, tool, ctx, toolInput),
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
		const exempt = new Set(input.allowlistExemptServers ?? []);
		for (const [name, tool] of Object.entries(tools)) {
			if (exempt.has(toolToServer[name])) filtered[name] = tool;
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
	const external = new Set(
		rows.filter((row) => row.transport !== 'builtin').map((row) => row.name)
	);
	const externalServers = [
		...new Set(Object.keys(filtered).map((name) => toolToServer[name]))
	].filter((server) => external.has(server));
	return {
		tools: filtered,
		toolToServer,
		deferred,
		externalServers: externalServers.sort(),
		close: async () => {
			for (const closer of closers.reverse()) {
				await closer().catch(() => undefined);
			}
		}
	};
}

/**
 * Swaps `attachment://<id>` arguments for the conversation's files before an
 * external server's tool runs, and logs which files went to which server.
 */
async function prepareExternalInput(
	row: McpServerRow,
	tool: string,
	ctx: CallerContext,
	input: unknown
): Promise<unknown> {
	try {
		const resolved = await resolveAttachmentRefs(input, { conversationId: ctx.conversationId });
		if (resolved.sent.length > 0) {
			log.info(`Sent attachments to MCP server ${row.name}`, {
				tool,
				user: ctx.userId,
				conversation: ctx.conversationId,
				attachments: resolved.sent
			});
		}
		return resolved.input;
	} catch (e) {
		log.warn(`Refused attachment references for MCP server ${row.name}`, {
			tool,
			user: ctx.userId,
			conversation: ctx.conversationId,
			error: e instanceof Error ? e.message : String(e)
		});
		throw e;
	}
}

interface OpenedServer {
	tools: Record<string, Tool>;
	close: () => Promise<void>;
	onError?: (error: unknown) => void;
}

/** Builtin servers are bound to the caller (user, workspace, conversation), so each turn gets its own in-memory pair. */
async function openBuiltin(row: McpServerRow, ctx: CallerContext): Promise<OpenedServer> {
	const conn = await connectServer(row, ctx);
	try {
		const listed = await listServerTools(conn, row);
		return { tools: listed as unknown as Record<string, Tool>, close: conn.close };
	} catch (e) {
		await conn.close().catch(() => undefined);
		throw e;
	}
}

// Errors that mean the transport is gone rather than that the tool call failed.
const CONNECTION_ERROR =
	/connection closed|not connected|ECONNREFUSED|ECONNRESET|EPIPE|socket hang up|fetch failed|terminated/i;

/**
 * External servers come from the shared pool; the lease is returned when the
 * turn ends. Once a server's tool list is known, a turn offers those tools
 * without connecting, and connects on the first call of one of them. A list
 * older than MCP_CATALOG_TTL_MS is listed again in the background, so the next
 * turn sees tools the server added or changed. OAuth servers are pooled per
 * user, since they act as the signed-in user.
 */
async function openPooled(row: McpServerRow, userId: string): Promise<OpenedServer> {
	const catalog = cachedMcpTools(row, userId);
	if (!catalog) {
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
	if (Date.now() - catalog.listedAt > MCP_CATALOG_TTL_MS) void refreshMcpTools(row, userId);
	const tools: Record<string, Tool> = {};
	for (const [name, listed] of Object.entries(catalog.tools)) {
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
	{
		includePrivate = true,
		canvasByConversation = false
	}: {
		includePrivate?: boolean;
		/** List the canvas tools in their gateway form (see BuildToolsInput.canvasByConversation). */
		canvasByConversation?: boolean;
	} = {}
): Promise<ToolInfo[]> {
	const built = await buildTools({
		userId,
		memoryEnabled: true,
		listing: includePrivate,
		canvasByConversation
	});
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
