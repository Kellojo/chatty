import type { UIMessage } from 'ai';
import type { AgentAlertMode, RunAlert } from './agent-alerts.js';
import type { AgentCodingTarget, CodingConversationSummary } from './coding-environments.js';
import type { BoardItem } from './boards/items.js';

export type { UIMessage };

/** Which text the automatic privacy check reads: the user's message or the reply. */
export type PrivacyCheckKind = 'message' | 'reply';
/** Where an automatic privacy check stands; see the `conversation.privacy_check` event. */
export type PrivacyCheckState = 'checking' | 'late' | 'clear' | 'private' | 'failed' | 'paused';
/** Attachments the privacy check can't read (it reads text only). */
export type UnreadAttachment = 'images' | 'audio' | 'pdfs' | 'files';

export interface Provider {
	id: string;
	name: string;
	type: 'anthropic' | 'openai-compatible';
	baseUrl: string | null;
	hasApiKey: boolean;
	enabled: boolean;
	/** An admin trusts this provider with private data ("Can process private data"). */
	allowPrivate: boolean;
	createdAt: number;
}

export interface ChatModel {
	id: string;
	providerId: string;
	modelId: string;
	displayName: string;
	capabilities: string[];
	enabled: boolean;
	priceInput: number | null;
	priceOutput: number | null;
	priceCacheRead?: number | null;
	priceCacheWrite?: number | null;
}

export type ModelRole =
	| 'chat'
	| 'title'
	| 'memory'
	| 'image'
	| 'compaction'
	| 'speech-to-text'
	| 'text-to-speech'
	| 'decisions';

export type RoleDefaults = Partial<Record<ModelRole, string>>;

export interface ModelsByProvider {
	provider: Provider;
	models: ChatModel[];
}

/**
 * The enabled models as the model pickers need them: a slimmed-down
 * ModelsByProvider (which also fits), sent once per change (see model-catalog).
 */
export interface PickerModelGroup {
	provider: Pick<Provider, 'id' | 'name' | 'type' | 'baseUrl' | 'allowPrivate'>;
	models: Pick<ChatModel, 'providerId' | 'modelId' | 'displayName' | 'capabilities'>[];
}

/** What a page load says about the picker models; `groups` only on a full page load. */
export interface ModelCatalogInfo {
	/** Changes whenever the picker models do. */
	version: string;
	/** How many models there are. */
	count: number;
	groups?: PickerModelGroup[];
}

export interface ToolInfo {
	name: string;
	description: string;
	server: string;
	/** From a server bundled with Chatty, not one an admin added. */
	builtin?: boolean;
}

export interface McpServerInfo {
	id: string;
	name: string;
	transport: 'builtin' | 'stdio' | 'http' | 'sse';
	url: string | null;
	/** stdio only: executable and arguments spawned on the host. */
	command: string | null;
	args: string[];
	hasToken: boolean;
	enabled: boolean;
	builtin: boolean;
	/** 'deferred': the model loads these tools on demand via search_tools. */
	loadMode: 'always' | 'deferred';
	/** 'oauth': every user signs in to the server themselves (Settings → Connected apps). */
	auth: 'token' | 'oauth';
	/** OAuth: a client registered by hand; null registers Chatty automatically. */
	oauthClientId: string | null;
	hasOauthClientSecret: boolean;
	oauthScope: string | null;
	/** Tools listed on the last successful connect; null before the first. */
	toolCount: number | null;
	/** Estimated prompt tokens of those tools' definitions; null before the first connect. */
	toolTokens: number | null;
	/** Only offered to the user who added it; otherwise shared with everyone. */
	personal: boolean;
	/** Returns private data: only offered to chats whose every model is trusted with it. */
	private: boolean;
}

/** A server's tool calls over the usage window (Settings → MCP servers). */
export interface McpServerUsage {
	calls: number;
	errors: number;
	/** Distinct users who called its tools. */
	users: number;
	/** Latest call ever made, even before the window. */
	lastUsedAt: number | null;
}

export interface McpToolUsage {
	name: string;
	calls: number;
	errors: number;
	users: number;
	avgMs: number;
	lastUsedAt: number;
}

export interface McpServerUsageDetail {
	/** Length of the window in days. */
	days: number;
	users: number;
	/** Most used first; tools never called in the window are absent. */
	tools: McpToolUsage[];
	/** One entry per UTC day of the window, oldest first. */
	daily: { day: string; calls: number; errors: number }[];
}

/** A user's API key usage over a period (Settings → API → Statistics). */
export interface ApiKeyUsageStats {
	days: number;
	/** Keys with at least one request in the period, most used first (may include deleted keys). */
	keys: {
		keyId: string;
		/** Model requests made with the key, including those of agent runs it started. */
		requests: number;
		failed: number;
		/** Agent runs the key started. */
		runs: number;
		/** Input (incl. cached) plus output tokens. */
		tokens: number;
		costUsd: number;
		/** Requests that reported a cost; fewer than `requests` means `costUsd` is a lower bound. */
		pricedRequests: number;
		avgLatencyMs: number | null;
		lastUsedAt: number;
	}[];
	/** One entry per UTC day, oldest first; each metric keyed by key id (absent: none). */
	daily: {
		day: string;
		requests: Record<string, number>;
		failed: Record<string, number>;
		tokens: Record<string, number>;
		/** USD, from requests that reported a cost. */
		cost: Record<string, number>;
	}[];
}

/** All servers' tool calls over a period (Settings → MCP servers → Statistics). */
export interface McpUsageStats {
	days: number;
	/** Distinct users who called any MCP tool. */
	users: number;
	/** Servers with at least one call, most used first. */
	servers: {
		serverId: string;
		calls: number;
		errors: number;
		users: number;
		avgMs: number;
		lastUsedAt: number;
	}[];
	/** One entry per UTC day, oldest first; calls and errors keyed by server id (absent: none). */
	daily: { day: string; calls: Record<string, number>; errors: Record<string, number> }[];
}

/** An OAuth MCP server as the signed-in user sees it on Settings → Connected apps. */
export interface McpConnectionInfo {
	id: string;
	name: string;
	url: string;
	connected: boolean;
}

export interface Conversation {
	id: string;
	kind: 'chat' | 'agent-run' | 'research';
	title: string;
	providerId: string | null;
	modelId: string | null;
	systemPrompt: string | null;
	memoryEnabled: boolean;
	maxSteps: number | null;
	temperature: number | null;
	maxTokens: number | null;
	pinned: boolean;
	/** Private: may only use providers trusted with private data. */
	private: boolean;
	/** Set when Chatty made the chat private on its own, e.g. "Marked private automatically: looks like health". */
	privateReason: string | null;
	agentId: string | null;
	/** 'dispatch': started by Chatty as an agent run the user can reply to. */
	origin: ConversationOrigin;
	/** The conversation's latest agent run, if an agent run created it. */
	agentRun: { id: string; status: AgentRunStatus } | null;
	settledAt: number | null;
	settledReason: 'manual' | 'auto' | null;
	/** Hidden from the active list until then (ms); null when not snoozed. */
	snoozedUntil: number | null;
	/** When a snooze last ended; the list sorts it like activity then. */
	wokeAt: number | null;
	/** Set when the conversation is a coding task run on a T3 Code server. */
	coding: CodingConversationSummary | null;
	/** The conversation has a canvas (opens in canvas view, board icon in the sidebar). */
	hasBoard: boolean;
	/** The newest message's text as one plain line; only on the sidebar's lists. */
	preview?: string | null;
	createdAt: number;
	updatedAt: number;
}

export type ConversationOrigin = 'user' | 'dispatch';

export const AGENT_EVENT_NAMES = [
	'memory.changed',
	'chat.created',
	'chat.message_completed',
	'skill.created',
	'skill.updated',
	'skill.deleted',
	'coding.thread.finished'
] as const;

export type AgentEventName = (typeof AGENT_EVENT_NAMES)[number];

/** Private-data switches for the app shell (layout data `privateData`). */
export interface PrivateDataStatus {
	/** Settings → Private data → Allow private data: the private toggles are shown at all. */
	enabled: boolean;
	/** At least one enabled provider may process private data (else the toggles are disabled). */
	available: boolean;
	/** The speech-to-text role only reaches trusted providers (dictation in private chats). */
	sttTrusted: boolean;
	/** The text-to-speech role only reaches trusted providers (server read-aloud in private chats). */
	ttsTrusted: boolean;
}

export type ServerEvent =
	| { type: 'chat.created'; conversationId: string }
	/**
	 * A canvas board changed (one applyOps call). `version` is the board's new version; an open
	 * canvas ignores versions it has and refetches on a gap. Items carry no HTML content.
	 */
	| {
			type: 'board.updated';
			conversationId: string;
			boardId: string;
			version: number;
			items: BoardItem[];
			deleted: string[];
			/** Set when an AI turn made the change (the user message it answers). */
			turnId: string | null;
	  }
	/** `agentRunId` is set when an agent run's turn produced the message (its run event notifies instead). */
	| { type: 'chat.message_completed'; conversationId: string; agentRunId?: string }
	| { type: 'chat.stream.started'; conversationId: string; startedAt?: number }
	| { type: 'chat.stream.finished'; conversationId: string }
	/** Persisted messages changed outside a live stream; an open chat should reload them. */
	| { type: 'chat.messages.updated'; conversationId: string }
	/**
	 * The conversation's queued messages or its paused state changed. `error`
	 * is set when the server failed to send the next one (the queue is paused).
	 */
	| { type: 'chat.queue.updated'; conversationId: string; error?: string }
	| { type: 'conversation.updated'; conversationId: string }
	/**
	 * The conversation's shown version changed: a branch was switched to or
	 * deleted, or an edit/regenerate started a new one. An open chat should
	 * reload its active path (e.g. GET /api/conversations/[id]/messages).
	 */
	| { type: 'conversation.branch_changed'; conversationId: string }
	| { type: 'conversation.compacted'; conversationId: string }
	/**
	 * The conversation became private (or public again). `reason` is set when
	 * Chatty made it private on its own: a turn read private data (sticky taint)
	 * or a message looked private (automatic check). `noticed`: the reply shows
	 * a notice for it already, so the client needn't say it again.
	 */
	| {
			type: 'conversation.privacy';
			conversationId: string;
			private: boolean;
			reason?: string;
			noticed?: boolean;
	  }
	/**
	 * How the automatic privacy check of a message (`kind: 'message'`) or a
	 * reply is going, so the chat can show it: `checking`, then `clear`,
	 * `private` or `failed`; `late` in between when it ran out of time (the
	 * turn went ahead, the check keeps going); `paused` when checks are paused.
	 * For `private`: `promoted` (this check made the chat private) and `noticed`
	 * (a notice is in the chat). `unread`: attachments the check couldn't read.
	 */
	| {
			type: 'conversation.privacy_check';
			conversationId: string;
			messageId: string;
			kind: PrivacyCheckKind;
			state: PrivacyCheckState;
			labels?: string[];
			promoted?: boolean;
			noticed?: boolean;
			unread?: UnreadAttachment[];
	  }
	| { type: 'conversation.settle_changed'; conversationIds: string[]; settled: boolean }
	| { type: 'conversation.snooze_changed'; conversationIds: string[]; snoozed: boolean }
	/** The conversation was moved to trash; lists should drop it. */
	| { type: 'conversation.deleted'; conversationId: string }
	/** A coding task's status, pending approval, branch or PR changed. */
	| { type: 'coding.task.updated'; conversationId: string }
	/** A coding task started waiting for the user's approval or answer. */
	| { type: 'coding.task.awaiting_input'; conversationId: string }
	/** A coding task's agent run ended (completed, failed or interrupted). */
	| {
			type: 'coding.thread.finished';
			conversationId: string;
			status: 'completed' | 'failed' | 'interrupted';
			branch: string | null;
			prUrl: string | null;
			/** Set when this ends an agent's run (its run event notifies instead). */
			agentRunId?: string;
	  }
	| {
			type: 'memory.changed';
			scope: 'user' | 'shared';
			path: string;
			action: 'create' | 'update' | 'delete';
			author: string;
			/** Set when an agent run made the change (lets that agent ignore its own writes). */
			agentRunId?: string;
			/** 'privacy': only the note's privacy changed (memory cleanup ignores these). */
			origin?: 'privacy';
			/**
			 * The note is private (after a write or move; before a delete). Only
			 * private agents get the event: the path alone can be sensitive.
			 */
			private?: boolean;
	  }
	| { type: 'agent.run.started'; agentId: string; runId: string; conversationId?: string }
	| { type: 'agent.run.progress'; agentId: string; runId: string }
	/** The run ended its turn with a question (`ask_user`) and waits for the user's reply. */
	| {
			type: 'agent.run.awaiting_input';
			agentId: string;
			runId: string;
			conversationId: string;
			question: string;
	  }
	| {
			type: 'agent.run.finished';
			agentId: string;
			runId: string;
			status: AgentRunStatus;
			/** The run's conversation, and whether it is a visible (dispatched) chat. */
			conversationId?: string;
			visible?: boolean;
			/** What the run reported, if its agent decides when to alert. */
			alert?: RunAlert | null;
			/** The run needs no notice: nothing new, muted by its agent's setting, or stopped by you. */
			quiet?: boolean;
			/** The pull request a coding agent's run opened. */
			prUrl?: string | null;
	  }
	| { type: 'skills.changed' }
	| { type: 'skill.created'; name: string; scope: 'user' | 'shared' }
	| { type: 'skill.updated'; name: string; scope: 'user' | 'shared' }
	| { type: 'skill.deleted'; name: string; scope: 'user' | 'shared' }
	| { type: 'proxy.request.started'; requestId: string }
	| { type: 'proxy.request.finished'; requestId: string; status: 'complete' | 'failed' };

export type AgentTriggerType = 'persona' | 'schedule' | 'http' | 'manual' | 'event';

export interface AgentTriggerConfig {
	cron?: string;
	instructions?: string;
	event?: AgentEventName;
	every?: number;
}

export interface Agent {
	id: string;
	userId: string | null;
	name: string;
	description: string;
	systemPrompt: string;
	providerId: string | null;
	modelId: string | null;
	skillNames: string[];
	toolAllowlist: string[] | null;
	triggerType: AgentTriggerType;
	triggerConfig: AgentTriggerConfig;
	maxSteps: number | null;
	/** Whether runs may ask the user questions; anything but 'never' makes runs visible chats. */
	canAsk: AgentCanAsk;
	/** Which finished runs alert the owner; failures and questions always do. */
	alertMode: AgentAlertMode;
	/** Set for coding agents: each run is a T3 coding task with this target. */
	codingTarget: AgentCodingTarget | null;
	enabled: boolean;
	/** Private: runs may only use providers trusted with private data. */
	private: boolean;
	lastRunAt: number | null;
	nextRunAt: number | null;
	createdAt: number;
	updatedAt: number;
}

export type AgentRunTrigger = 'schedule' | 'http' | 'manual' | 'chat' | 'event';

export const AGENT_CAN_ASK_VALUES = ['never', 'approvals', 'any'] as const;
export type AgentCanAsk = (typeof AGENT_CAN_ASK_VALUES)[number];

/**
 * `awaiting_input`: the run asked the user a question and waits for a reply.
 * `dismissed`: that question was left unanswered (settled, deleted, stopped or expired).
 */
export type AgentRunStatus = 'running' | 'success' | 'failed' | 'awaiting_input' | 'dismissed';

export interface AgentRun {
	id: string;
	agentId: string;
	userId: string;
	trigger: AgentRunTrigger;
	status: AgentRunStatus;
	conversationId: string | null;
	error: string | null;
	startedAt: number;
	endedAt: number | null;
	/** What a run that decides itself when to alert reported; null for other runs. */
	alert: RunAlert | null;
}

/** What started a dispatched chat (an agent run), for its "Started by" chip. */
export interface DispatchInfo {
	runId: string;
	agentId: string;
	/** Null once the agent was deleted (its runs go with it). */
	agentName: string | null;
	trigger: AgentRunTrigger | null;
	startedAt: number | null;
	status: AgentRunStatus | null;
}

export interface ApiKey {
	id: string;
	label: string;
	scopes: string[];
	/** MCP gateway access (keys with `mcp:use`); null: the default servers. */
	mcpAccess: McpKeyAccess | null;
	/** Name of the OAuth client that signed in with this key (MCP gateway); null for keys made by hand. */
	oauthClient: string | null;
	createdAt: number;
	lastUsedAt: number | null;
}

/**
 * What an API key with the `mcp:use` scope may use through the MCP gateway: per server,
 * all of its tools (null, including ones it adds later) or only the listed ones.
 */
export type McpKeyAccess = { serverId: string; tools: string[] | null }[];

/** An enabled MCP server as the MCP gateway (Settings → API) shows it. */
export interface McpGatewayServer {
	id: string;
	name: string;
	builtin: boolean;
	transport: string;
	/** Tools listed on the last successful connect; null before the first. */
	toolCount: number | null;
	/** Part of a new key's access unless changed. */
	exposedByDefault: boolean;
	/** OAuth server the user hasn't signed in to: its tools are missing until they do. */
	needsSignIn: boolean;
}

/** Gateway tool calls over a window, for one user. */
export interface McpGatewayUsage {
	days: number;
	calls: number;
	errors: number;
	/** Per API key id (may include deleted keys). */
	byKey: Record<string, McpGatewayUsageTotals>;
	/** Per server id. */
	byServer: Record<string, McpGatewayUsageTotals & { topTools: { tool: string; calls: number }[] }>;
}

export interface McpGatewayUsageTotals {
	calls: number;
	errors: number;
	lastUsedAt: number;
}

export interface ModelMappingTarget {
	providerId: string;
	modelId: string;
}

export interface ModelMapping {
	id: string;
	name: string;
	targets: ModelMappingTarget[];
	enabled: boolean;
	/** May only route to providers trusted with private data. */
	trustedOnly: boolean;
	createdAt: number;
	capabilities?: string[];
}

export type ProxyRequestStatus = 'running' | 'complete' | 'failed';

export type RequestSource = 'proxy' | 'chat' | 'agent';

/** What a logged provider call was for: text generation, or another kind of model call. */
export type RequestPurpose =
	'completion' | 'title' | 'compaction' | 'transcription' | 'speech' | 'image' | 'privacy';

export interface ProxyRequest {
	id: string;
	userId: string;
	apiKeyId: string | null;
	endpoint: string;
	requestedModel: string;
	mappingId: string | null;
	providerId: string | null;
	modelId: string | null;
	fallbackIndex: number;
	status: ProxyRequestStatus;
	httpStatus: number | null;
	startedAt: number;
	latencyMs: number | null;
	inputTokens: number | null;
	outputTokens: number | null;
	cacheReadTokens: number | null;
	cacheWriteTokens: number | null;
	costUsd: number | null;
	/** Model call start -> first generated token; null when not timed. */
	ttftMs: number | null;
	/** First generated token -> end of the model call; null when not timed. */
	decodeMs: number | null;
	stream: boolean;
	error: string | null;
	source: RequestSource;
	conversationId: string | null;
	runId: string | null;
	messageId: string | null;
	stepIndex: number;
	purpose: RequestPurpose;
}

/**
 * Rough character sizes of the prompt contributors, captured at generation
 * time. Only used to show each one's relative share of the input (percentages
 * in the UI) — not token counts and not for billing.
 */
export interface PromptCharBreakdown {
	/** Conversation prompt + global instructions. */
	system: number;
	/** Bound skill bodies + the available-skills index. */
	skills: number;
	/** Learned preferences from memory. Absent on older rows. */
	memory?: number;
	/** Serialized tool definitions (MCP + builtin). */
	tools: number;
	/** Conversation history (messages, tool results, attachments). */
	messages: number;
}

export interface MessageUsage {
	providerId: string;
	modelId: string;
	inputTokens: number | null;
	outputTokens: number | null;
	totalTokens: number | null;
	latencyMs: number | null;
	costUsd: number | null;
	/** Summed over the reply's model calls (tool runs excluded); absent on untimed rows. */
	ttftMs?: number | null;
	decodeMs?: number | null;
	/** Tokens the conversation holds after this reply: its final step's prompt plus output. Absent on older rows. */
	contextTokens?: number | null;
	/** The model's context window when the reply was generated. Absent on older rows. */
	contextLength?: number | null;
	/** Input tokens of the reply's final model call, the prompt `promptChars` describes. Absent on older rows. */
	promptTokens?: number | null;
	/** Shape of the final model call's prompt. Present on newer messages; absent on pre-breakdown rows. */
	promptChars?: PromptCharBreakdown;
}

export interface ChatMessage {
	id: string;
	conversationId: string;
	role: 'user' | 'assistant' | 'system';
	parts: unknown[];
	status: 'complete' | 'partial' | 'failed';
	error: string | null;
	usage: MessageUsage | null;
	createdAt: number;
	/** Set when the message has alternative versions (edits or regenerated replies). */
	branch?: MessageBranch;
	/** Stored facts about the message that aren't its content. */
	metadata?: MessageMetadata;
}

/** What the canvas had selected when a user message was sent (PLAN.md §6.2): "with 2 selected". */
export interface MessageBoardSelection {
	selected: number;
	/** Short labels of the selected items (at most 10). */
	labels: string[];
}

/** Stored per message (`messages.metadata_json`). */
export interface MessageMetadata {
	board?: MessageBoardSelection;
}

/** A message's place among its alternative versions, oldest first. */
export interface MessageBranch {
	index: number;
	count: number;
	ids: string[];
}

/** Client-side message metadata: usage for the info dialog, status for failed or stopped replies. */
export interface UIMessageMetadata {
	usage?: MessageUsage;
	status?: 'partial' | 'failed';
	error?: string | null;
	branch?: MessageBranch;
	/** User messages sent from the canvas with a selection. */
	board?: MessageBoardSelection;
}

export function chatMessageToUIMessage(message: ChatMessage): UIMessage {
	const metadata: UIMessageMetadata = {};
	if (message.usage) metadata.usage = message.usage;
	if (message.branch) metadata.branch = message.branch;
	if (message.metadata?.board) metadata.board = message.metadata.board;
	if (message.status !== 'complete') {
		metadata.status = message.status;
		metadata.error = message.error;
	}
	return {
		id: message.id,
		role: message.role,
		parts: message.parts as UIMessage['parts'],
		metadata: Object.keys(metadata).length > 0 ? metadata : undefined
	};
}

export type UserRole = 'admin' | 'user';

/** A user account as listed in the admin user-management settings. */
export interface AdminUser {
	id: string;
	name: string;
	email: string;
	image: string | null;
	role: UserRole;
	createdAt: number;
	/** Most recent session activity; null if they've never signed in. */
	lastActiveAt: number | null;
	/** better-auth provider ids they can sign in with, e.g. `credential`, `oidc`. */
	signInMethods: string[];
	/** Whether they can sign in with an email and password. */
	hasPassword: boolean;
}

/** A message waiting to be sent once the conversation's reply finishes. */
export interface QueuedMessage {
	id: string;
	/** The composer text as typed, including a leading `/skill <name>` command. */
	text: string;
	/** Attachments, already uploaded to the conversation. */
	files: { type: 'file'; url: string; mediaType: string; filename: string }[];
	createdAt: number;
}

/** A conversation's message queue, as the server keeps it. */
export interface MessageQueueState {
	items: QueuedMessage[];
	/** Waits for the user instead of sending when the reply ends. */
	paused: boolean;
}
