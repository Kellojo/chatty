// Client-safe types for coding environments (remote T3 Code servers) and the
// provider usage Chatty mirrors from them.

/** `unauthorized`: the server rejected the access token (expired or revoked). */
export type CodingEnvironmentStatus = 'unknown' | 'online' | 'error' | 'unauthorized';

/** Whether the last attempt to reach an environment failed (unreachable or token rejected). */
export const environmentFailed = (status: CodingEnvironmentStatus): boolean =>
	status === 'error' || status === 'unauthorized';

export interface CodingEnvironment {
	id: string;
	name: string;
	baseUrl: string;
	enabled: boolean;
	status: CodingEnvironmentStatus;
	serverVersion: string | null;
	/** Name the remote server reports for itself (e.g. its hostname). */
	environmentLabel: string | null;
	lastError: string | null;
	lastCheckedAt: number | null;
	lastSyncedAt: number | null;
	createdAt: number;
}

export type UsageWindowKind = 'session' | 'weekly' | 'monthly' | 'other';

/** One usage-limit bar (e.g. Claude "Session" 42%) for a provider account. */
export interface CodingUsageLimitWindow {
	environmentId: string;
	accountId: string;
	provider: string;
	accountLabel: string;
	accountEmail: string | null;
	accountPlan: string | null;
	windowId: string;
	windowKind: UsageWindowKind;
	windowLabel: string;
	usedPercent: number;
	resetsAt: number | null;
	checkedAt: number;
}

/** Extra resets a provider account can redeem to refill its limits early. */
export interface CodingResetCredits {
	environmentId: string;
	accountId: string;
	availableCount: number;
	/** When the soonest-expiring credit lapses; null if the server doesn't say. */
	nextExpiresAt: number | null;
	checkedAt: number;
}

/** One synced reading of a plan-limit window, for its burn-down history. */
export interface CodingUsageLimitSample {
	environmentId: string;
	accountId: string;
	windowId: string;
	sampledAt: number;
	usedPercent: number;
	resetsAt: number | null;
}

export interface CodingUsageDailyRow {
	environmentId: string;
	day: string;
	provider: string;
	model: string;
	inputTokens: number;
	cachedInputTokens: number;
	cacheCreationTokens: number;
	outputTokens: number;
	reasoningTokens: number;
	/** API-equivalent estimate unless the provider reported cost itself. */
	costUsd: number;
	/** False when some records had no known price (cost is a lower bound). */
	priced: boolean;
	sessions: number;
}

// ── coding tasks ─────────────────────────────────────────────────────────

/** Cookie remembering whether the new-chat page opens in chat or coding mode. */
export const START_MODE_COOKIE = 'chatty_start_mode';

/**
 * `waiting`: the run ended but the agent waits on background work it started
 * (a background task, delegated thread or watched pull request) and resumes
 * when it reports back.
 *
 * `draft`: saved while the environment was unreachable; nothing was sent to it
 * yet. Its first message goes out when the user starts it.
 */
export type CodingTaskStatus =
	| 'draft'
	| 'starting'
	| 'running'
	| 'awaiting_input'
	| 'waiting'
	| 'idle'
	| 'failed'
	| 'interrupted';

export type CodingWorkspaceMode = 'worktree' | 'local';

/** Last known state of a task's pull request, as T3 reports it. */
export const CODING_PR_STATES = ['open', 'draft', 'merged', 'closed'] as const;
export type CodingPullRequestState = (typeof CODING_PR_STATES)[number];

export function isCodingPullRequestState(value: unknown): value is CodingPullRequestState {
	return (CODING_PR_STATES as readonly unknown[]).includes(value);
}

/** How much the coding agent may do without asking (maps to T3 runtime modes). */
export const CODING_AUTONOMY_VALUES = ['supervised', 'auto-edits', 'auto', 'full-access'] as const;
export type CodingAutonomy = (typeof CODING_AUTONOMY_VALUES)[number];

/** Where a coding agent's runs start: everything needed to create a coding task. */
export interface AgentCodingTarget {
	environmentId: string;
	projectId: string;
	/** Project title when the target was saved (display only; the id is authoritative). */
	projectTitle: string;
	providerInstanceId: string;
	model: string;
	autonomy: CodingAutonomy;
	workspaceMode: CodingWorkspaceMode;
	/** Base branch for worktree runs; null for the project checkout. */
	baseBranch: string | null;
	/** Reasoning effort; missing or null uses the model's default. */
	effort?: CodingEffort | null;
}

export interface CodingPendingOption {
	id: string;
	label: string;
	/** Explanation of what choosing this option means (questions only). */
	description?: string;
}

/** Option id that turns a secret request down. */
export const SECRET_DECLINE_OPTION = 'decline';
/** Option id that turns a link request down. */
export const LINK_DECLINE_OPTION = 'decline';

/**
 * An approval, question, secret or link request from the coding agent waiting
 * on the user. A secret or link request's `requestId` is its T3 turn item id.
 * A secret is typed into the card itself (never the composer) and goes
 * straight to T3. A link request asks to pair another T3 machine, which only
 * T3 Code itself can do; Chatty can decline it, and a new message dismisses it.
 */
/** One value of a multi-field secret request, answered under its `name`. */
export interface CodingSecretField {
	name: string;
	label: string;
	placeholder?: string;
	/** False for a value that may show as typed (e.g. a username). */
	secret: boolean;
}

export interface CodingPendingRequest {
	requestId: string;
	kind: 'approval' | 'question' | 'secret' | 'link';
	/** Where to get the secret (e.g. a token settings page), or the machine to link. */
	url?: string;
	/** Input placeholder (secrets only). */
	placeholder?: string;
	/**
	 * Several values asked for in one card (secrets only, e.g. username and
	 * password), answered together. Without it the card takes one secret.
	 */
	fields?: CodingSecretField[];
	/** T3 question id the answer is keyed by (questions only). */
	questionId?: string;
	title: string;
	detail: string | null;
	/** Approval decisions or question choices; empty for free-text questions. */
	options: CodingPendingOption[];
	allowFreeText: boolean;
	createdAt: number;
	/** The option the asker recommends; highlighted (else the first option is). */
	recommendedOptionId?: string;
	/** An option that hands the decision back ("Decide yourself"): a quiet action, not a choice. */
	deferOptionId?: string;
}

/** The decision that turns an approval down, which a typed reply goes with. */
export function codingDeclineOption(
	request: CodingPendingRequest
): CodingPendingOption | undefined {
	return request.options.find((o) => /^(decline|deny|reject|cancel|abort)/i.test(o.id));
}

/**
 * Whether text typed in the composer answers the request: a question that
 * takes free text, or an approval it can decline (the text goes along as the
 * agent's feedback).
 */
export function acceptsTypedAnswer(request: CodingPendingRequest): boolean {
	if (!request.allowFreeText || request.kind === 'secret' || request.kind === 'link') return false;
	return request.kind === 'question' || codingDeclineOption(request) !== undefined;
}

export interface CodingConversation {
	conversationId: string;
	environmentId: string | null;
	projectId: string;
	projectTitle: string;
	threadId: string | null;
	providerInstanceId: string;
	model: string;
	/** Reasoning effort; null uses the model's default. */
	effort: CodingEffort | null;
	runtimeMode: string;
	workspaceMode: CodingWorkspaceMode;
	baseBranch: string | null;
	branch: string | null;
	prUrl: string | null;
	/** Null when there is no PR or T3 hasn't observed its state yet. */
	prState: CodingPullRequestState | null;
	status: CodingTaskStatus;
	pendingRequest: CodingPendingRequest | null;
	lastError: string | null;
	/** A draft that starts by itself once its environment is back online. */
	autoStart: boolean;
	/** Start of the agent run in progress (ms), null when nothing runs. */
	runStartedAt: number | null;
	/** Lines changed on the task's branch / working tree, null until known. */
	diff: CodingDiffStat | null;
	/** How full the agent's context is, null until the agent reports it. */
	context: CodingContextUsage | null;
}

export interface CodingContextUsage {
	tokens: number;
	/** The model's context window; null when it isn't known. */
	length: number | null;
}

export interface CodingDiffStat {
	insertions: number;
	deletions: number;
}

/** What the conversation list shows about a coding task. */
export interface CodingConversationSummary {
	projectTitle: string;
	status: CodingTaskStatus;
	/** Start of the agent run in progress (ms), null when nothing runs. */
	runStartedAt: number | null;
	diff: CodingDiffStat | null;
	/** Set when the task has a pull request; null state means not yet observed. */
	pullRequest: { state: CodingPullRequestState | null } | null;
}

/** A provider instance + model slug on a T3 server. */
export interface CodingModelRef {
	providerInstanceId: string;
	model: string;
}

/** A reasoning effort as sent to T3: the model option it sets and the chosen level. */
export interface CodingEffort {
	/** T3 option id; differs per provider (`effort`, `reasoningEffort`, …). */
	id: string;
	value: string;
}

/** The reasoning effort levels a model offers. */
export interface CodingModelEffort {
	/** T3 option id (see CodingEffort). */
	id: string;
	levels: { value: string; label: string }[];
	/** The level used when none is chosen, if T3 says. */
	default: string | null;
}

/** T3's default model, with the effort level T3 sets for it (if any). */
export interface CodingDefaultModel extends CodingModelRef {
	effort?: string;
}

/**
 * The user's default model for coding tasks, applied on every environment that
 * offers it. Instance ids can differ between environments, so `provider` (the
 * T3 driver) finds the same model under another instance.
 */
export interface CodingModelChoice extends CodingModelRef {
	/** Empty when unknown: then only the exact instance matches. */
	provider: string;
	/** Effort level, where the model offers it; null uses the model's default. */
	effort: string | null;
}

/** The option for `choice` on an environment: the same instance, else the same provider's model. */
export function findChosenModel(
	models: CodingModelOption[],
	choice: CodingModelChoice
): CodingModelOption | null {
	const same = models.filter((m) => m.model === choice.model);
	return (
		same.find((m) => m.providerInstanceId === choice.providerInstanceId) ??
		same.find((m) => m.provider === choice.provider) ??
		null
	);
}

/**
 * What new tasks start with on an environment: the user's default where it's
 * offered, else T3's. `effort` is null when neither sets one the model has.
 */
export function effectiveDefaultModel(
	models: CodingModelOption[],
	choice: CodingModelChoice | null,
	t3Default: CodingDefaultModel | null
): { model: CodingModelOption; effort: string | null } | null {
	const isT3Default = (m: CodingModelOption) =>
		m.providerInstanceId === t3Default?.providerInstanceId && m.model === t3Default.model;
	const chosen = choice && findChosenModel(models, choice);
	const model = chosen ?? models.find(isT3Default);
	if (!model) return null;
	const wanted = [
		chosen ? choice?.effort : null,
		isT3Default(model) ? t3Default?.effort : null,
		model.effort?.default
	];
	const effort = wanted.find((v) => !!v && model.effort?.levels.some((l) => l.value === v));
	return { model, effort: effort ?? null };
}

/**
 * Project id that stands for "no project": T3's scratch project, where each
 * thread gets its own empty folder. Resolved to the real id when a task starts,
 * so saved targets (agents, proposals) keep working if T3 recreates it.
 * `:` never appears in T3's UUID project ids.
 */
export const NO_PROJECT_ID = ':none';
export const NO_PROJECT_TITLE = 'No project';

export interface CodingProjectOption {
	id: string;
	title: string;
	/** The "no project" option (see NO_PROJECT_ID). */
	scratch?: boolean;
	defaultBranch: string | null;
	isGitRepo: boolean;
	/** T3's default model for new threads in this project (already resolved to an available one). */
	defaultModel: CodingDefaultModel | null;
	/** Per-project overrides of the environment defaults, from T3's settings. */
	defaultAutonomy: CodingAutonomy | null;
	defaultWorkspaceMode: CodingWorkspaceMode | null;
}

export interface CodingModelOption {
	providerInstanceId: string;
	provider: string;
	providerLabel: string;
	model: string;
	label: string;
	/** Starred in T3. */
	favorite: boolean;
	/** Missing when the model has no effort levels. */
	effort?: CodingModelEffort;
}

/** A past T3 Code thread that isn't in Chatty yet and can be imported by hand. */
export interface CodingHistoryThread {
	threadId: string;
	title: string;
	projectTitle: string;
	model: string;
	/** Epoch ms of the thread's last activity. */
	updatedAt: number;
	/** Archived on T3. */
	archived: boolean;
	/** Its conversation was deleted from Chatty before. */
	dismissed: boolean;
}

/** Threads one history import may bring in. */
export const MAX_HISTORY_IMPORT = 50;

export interface ParsedEnvironmentUrl {
	/** Server base URL without the `/pair` path, query or fragment. */
	baseUrl: string;
	/** One-time pairing code from a `…/pair#token=…` link, if present. */
	pairingToken: string | null;
}

/**
 * Splits a pasted T3 Code URL into its server base URL and pairing token.
 * Accepts plain base URLs and pairing links (`https://host/pair#token=abc`,
 * also behind a path prefix such as `https://host/t3/pair#token=abc`).
 * Returns null when the input isn't an http(s) URL.
 */
export function parseEnvironmentUrl(input: string): ParsedEnvironmentUrl | null {
	let url: URL;
	try {
		url = new URL(input.trim());
	} catch {
		return null;
	}
	if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
	const fromHash = new URLSearchParams(url.hash.replace(/^#/, '')).get('token');
	const pairingToken = (fromHash ?? url.searchParams.get('token'))?.trim() || null;
	const path = url.pathname.replace(/\/+$/, '').replace(/\/pair$/, '');
	return { baseUrl: `${url.origin}${path}`, pairingToken };
}

/**
 * The repository name from a clone source: `owner/repo`, an HTTPS URL
 * (`https://github.com/owner/repo.git`) or an SSH URL (`git@host:owner/repo.git`).
 * Returns null when no name can be derived.
 */
export function repositoryName(source: string): string | null {
	const path = source
		.trim()
		.replace(/[?#].*$/, '')
		.replace(/^[a-z][\w+.-]*:\/\/[^/]*/i, '') // scheme://host
		.replace(/^[^@/\s]+@[^:/]+:/, '') // user@host:
		.replace(/\/+$/, '');
	const last = path
		.split('/')
		.pop()
		?.replace(/\.git$/i, '');
	return last && /^[\w.-]+$/.test(last) && last !== '.' && last !== '..' ? last : null;
}

const PROVIDER_LABELS: Record<string, string> = {
	claude: 'Claude',
	claudeAgent: 'Claude',
	codex: 'Codex',
	cursor: 'Cursor',
	opencode: 'OpenCode',
	grok: 'Grok',
	antigravity: 'Antigravity',
	pi: 'Pi',
	muse: 'Muse'
};

export function providerLabel(provider: string): string {
	return PROVIDER_LABELS[provider] ?? provider.charAt(0).toUpperCase() + provider.slice(1);
}
