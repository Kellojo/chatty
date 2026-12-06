import {
	createMCPClient,
	type ListToolsResult,
	type MCPClient,
	type MCPTransport
} from '@ai-sdk/mcp';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { decryptSecret } from '../crypto.js';
import { getDb, type Db } from '../db/index.js';
import {
	getMcpServer,
	parseMcpArgs,
	setMcpToolStats,
	type McpServerRow
} from '../db/repo/mcp-servers.js';
import { estimateToolTokens } from '../llm/promptBreakdown.js';
import { createLogger } from '../logger.js';
import { restrictedFetchFor } from './access.js';
import { connectionAuthProvider, oauthFetch, toSignInError } from './oauth.js';
import { BUILTIN_SERVERS } from './servers/index.js';
import type { CallerContext } from './types.js';

const log = createLogger('mcp-client');

export interface ServerConnection {
	client: MCPClient;
	close: () => Promise<void>;
}

/** How long connecting to or listing the tools of one MCP server may take. */
export const MCP_TIMEOUT_MS = 15_000;
/** Listing tools is one round trip on a live connection, so it gets a shorter budget. */
export const MCP_LIST_TIMEOUT_MS = 5_000;

/**
 * Rejects if `promise` doesn't settle within `ms`. A value that arrives after
 * the timeout is handed to `onLate` (e.g. to close a connection nobody uses).
 */
export async function withTimeout<T>(
	promise: Promise<T>,
	label: string,
	onLate?: (value: T) => void,
	ms = MCP_TIMEOUT_MS
): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	let timedOut = false;
	const timeout = new Promise<never>((_, reject) => {
		timer = setTimeout(() => {
			timedOut = true;
			reject(new Error(`${label} timed out after ${ms / 1000}s`));
		}, ms);
	});
	try {
		return await Promise.race([promise, timeout]);
	} finally {
		clearTimeout(timer);
		if (timedOut && onLate) promise.then(onLate, () => undefined);
	}
}

export type McpToolSet = Awaited<ReturnType<MCPClient['tools']>>;

async function listAllDefinitions(client: MCPClient): Promise<ListToolsResult> {
	let page = await client.listTools();
	const tools = [...page.tools];
	while (page.nextCursor != null) {
		page = await client.listTools({ params: { cursor: page.nextCursor } });
		tools.push(...page.tools);
	}
	return { ...page, tools };
}

/**
 * Lists a connected server's tools within MCP_LIST_TIMEOUT_MS and remembers how
 * many there are and how much prompt they take, for Settings → MCP servers.
 * Also returns the raw definitions, from which another connection to the same
 * server can make its tools without listing again (`toolsFromDefinitions`).
 */
export async function listServerToolDefinitions(
	conn: ServerConnection,
	row: McpServerRow
): Promise<{ definitions: ListToolsResult; tools: McpToolSet }> {
	const definitions = await withTimeout(
		listAllDefinitions(conn.client),
		`Listing tools of MCP server ${row.name}`,
		undefined,
		MCP_LIST_TIMEOUT_MS
	);
	const tools = conn.client.toolsFromDefinitions(definitions);
	try {
		// Only writes when the stats changed.
		setMcpToolStats(getDb(), row.id, Object.keys(tools).length, estimateToolTokens(tools));
	} catch (e) {
		// Only shown in settings: never fail a turn over it.
		log.warn(`Recording the tool stats of ${row.name} failed`, { error: String(e) });
	}
	return { definitions, tools };
}

/** listServerToolDefinitions, for callers that only need the tools. */
export async function listServerTools(
	conn: ServerConnection,
	row: McpServerRow
): Promise<McpToolSet> {
	return (await listServerToolDefinitions(conn, row)).tools;
}

/** Connects to an MCP server; a dead or slow server fails after MCP_TIMEOUT_MS. */
export function connectServer(row: McpServerRow, ctx: CallerContext): Promise<ServerConnection> {
	return withTimeout(
		openServer(row, ctx),
		`Connecting to MCP server ${row.name}`,
		(conn) => void conn.close().catch(() => undefined)
	);
}

/**
 * The AI SDK's MCP client drops an aborted request locally but never tells the
 * server, so a builtin tool (e.g. `wait`) would keep running. Sends the
 * protocol's `notifications/cancelled` when a request's signal aborts; the
 * server then aborts the handler's `extra.signal`. A cancel for a request that
 * already finished is ignored by the server.
 */
export function forwardCancellation(transport: InMemoryTransport): InMemoryTransport {
	const send = transport.send.bind(transport);
	transport.send = async (message, options) => {
		const signal = (options as { signal?: AbortSignal } | undefined)?.signal;
		if (signal && 'id' in message && 'method' in message && !signal.aborted) {
			const requestId = message.id;
			signal.addEventListener(
				'abort',
				() => {
					void send({
						jsonrpc: '2.0',
						method: 'notifications/cancelled',
						params: { requestId, reason: String(signal.reason ?? 'aborted') }
					}).catch(() => undefined);
				},
				{ once: true }
			);
		}
		return send(message, options);
	};
	return transport;
}

async function openServer(row: McpServerRow, ctx: CallerContext): Promise<ServerConnection> {
	if (row.transport === 'builtin') {
		const factory = BUILTIN_SERVERS[row.name];
		if (!factory) throw new Error(`Unknown builtin MCP server: ${row.name}`);
		const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
		const server = factory(ctx);
		await server.connect(serverTransport);
		const client = await createMCPClient({
			transport: forwardCancellation(clientTransport) as unknown as MCPTransport,
			maxRetries: 2
		});
		return {
			client,
			close: async () => {
				await client.close();
				await server.close();
			}
		};
	}
	// A non-admin's personal server can't reach loopback or link-local addresses (see access.ts).
	const restrictedFetch = restrictedFetchFor(getDb(), row);
	if (row.transport === 'stdio') {
		// Only admins add stdio servers; one whose owner lost admin no longer runs.
		if (restrictedFetch)
			throw new Error(`MCP server ${row.name} runs a command, which needs an admin owner`);
		return connectStdio(row);
	}
	if (!row.url) throw new Error(`MCP server ${row.name} has no url configured`);
	const type = row.transport === 'sse' ? 'sse' : 'http';
	if (row.auth === 'oauth') {
		// The caller's own access token; refreshed by the transport when it expires.
		const authProvider = connectionAuthProvider(getDb(), row, ctx.userId);
		try {
			const client = await createMCPClient({
				// Token refreshes go through oauthFetch too (see there).
				transport: { type, url: row.url, authProvider, fetch: restrictedFetch ?? oauthFetch },
				maxRetries: 2
			});
			return { client, close: () => client.close() };
		} catch (e) {
			throw toSignInError(e, row);
		}
	}
	const headers: Record<string, string> = {};
	if (row.token_enc) headers.authorization = `Bearer ${decryptSecret(row.token_enc)}`;
	const client = await createMCPClient({
		transport: {
			type,
			url: row.url,
			headers,
			...(restrictedFetch ? { fetch: restrictedFetch } : {})
		},
		maxRetries: 2
	});
	return { client, close: () => client.close() };
}

/**
 * Spawns the configured command (no shell) and talks MCP over its stdio. The
 * child only inherits the SDK's minimal default environment (PATH, HOME, ...),
 * not Chatty's own secrets. `close()` always terminates the process, and a
 * failed handshake does too, so no child outlives its connection.
 */
async function connectStdio(row: McpServerRow): Promise<ServerConnection> {
	if (!row.command) throw new Error(`MCP server ${row.name} has no command configured`);
	const transport = new StdioClientTransport({
		command: row.command,
		args: parseMcpArgs(row.args)
	});
	let client: MCPClient;
	try {
		client = await createMCPClient({
			transport: transport as unknown as MCPTransport,
			maxRetries: 2
		});
	} catch (e) {
		await transport.close().catch(() => undefined);
		throw e;
	}
	return {
		client,
		close: async () => {
			try {
				await client.close();
			} finally {
				await transport.close();
			}
		}
	};
}

export interface TestConnectionTool {
	name: string;
	description?: string;
	/** Estimated prompt tokens of this tool's definition. */
	tokens: number;
}

export interface TestConnectionResult {
	ok: boolean;
	tools: TestConnectionTool[];
	/** Estimated prompt tokens of all the server's tool definitions. */
	tokens?: number;
	error?: string;
}

const TEST_CTX: CallerContext = {
	userId: 'connection-test',
	role: 'admin',
	workspaceDir: null,
	documentsDir: ''
};

/** Connects once and lists the tools; OAuth servers are tested with `userId`'s sign-in. */
export async function testConnection(
	db: Db,
	serverId: string,
	userId?: string
): Promise<TestConnectionResult> {
	const row = getMcpServer(db, serverId);
	if (!row) return { ok: false, tools: [], error: 'Server not found' };
	try {
		const conn = await connectServer(row, userId ? { ...TEST_CTX, userId } : TEST_CTX);
		try {
			const tools = await listServerTools(conn, row);
			return {
				ok: true,
				tools: Object.entries(tools).map(([name, tool]) => ({
					name,
					description: typeof tool.description === 'string' ? tool.description : undefined,
					tokens: estimateToolTokens({ [name]: tool })
				})),
				tokens: estimateToolTokens(tools)
			};
		} finally {
			await conn.close();
		}
	} catch (e) {
		return { ok: false, tools: [], error: e instanceof Error ? e.message : String(e) };
	}
}
