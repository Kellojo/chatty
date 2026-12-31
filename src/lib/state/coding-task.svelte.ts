// Selection state for starting a coding task (environment, project, model,
// branch, autonomy). Shared by the start page's model picker (inside the
// prompt box) and the context bar below it.

import { SvelteMap } from 'svelte/reactivity';
import type {
	AgentCodingTarget,
	CodingAutonomy,
	CodingDefaultModel,
	CodingEffort,
	CodingEnvironment,
	CodingModelChoice,
	CodingModelOption,
	CodingModelRef,
	CodingProjectOption,
	CodingWorkspaceMode
} from '$lib/coding-environments.js';
import { findChosenModel, NO_PROJECT_ID } from '$lib/coding-environments.js';
import { CODING_OPTIONS_KEY } from '$lib/offline-cache.js';

/** Everything POST /api/coding/tasks needs. */
export interface CodingTaskDraft {
	environmentId: string;
	projectId: string;
	providerInstanceId: string;
	model: string;
	/** Left out when the model has no effort levels. */
	effort?: CodingEffort;
	autonomy: CodingAutonomy;
	workspaceMode: CodingWorkspaceMode;
	baseBranch?: string;
}

export interface CodingOptions {
	projects: CodingProjectOption[];
	models: CodingModelOption[];
	defaultModel: CodingDefaultModel | null;
	/** The environment's own default for new threads, when it reports one. */
	defaultAutonomy: CodingAutonomy | null;
	defaultWorkspaceMode: CodingWorkspaceMode | null;
}

export interface CodingBranch {
	name: string;
	isDefault: boolean;
	current: boolean;
}

interface BranchesResult {
	isRepo: boolean;
	branches: CodingBranch[];
}

interface Stored {
	environmentId?: string;
	projectId?: string;
	/** Where picks lived before they became a user setting; moved there once found. */
	modelChoice?: CodingModelRef;
	/** Only set once the user picked an autonomy level themselves. */
	autonomyChoice?: CodingAutonomy;
	/** Branch name, or LOCAL for the project checkout. */
	branch?: string;
}

const STORAGE_KEY = 'chatty.codingTask.last';
const CHECKOUTS_KEY = 'chatty.codingTask.checkouts';
// `:` can't appear in git ref names, so this never collides with a branch.
export const LOCAL_CHECKOUT = ':local';

export const AUTONOMY_OPTIONS: {
	value: CodingAutonomy;
	label: string;
	/** Fits a phone-width chip. */
	short: string;
	hint: string;
}[] = [
	{
		value: 'supervised',
		label: 'Ask first',
		short: 'Ask',
		hint: 'Asks before running commands or editing'
	},
	{
		value: 'auto-edits',
		label: 'Auto-accept edits',
		short: 'Edits',
		hint: 'Edits freely, asks before commands'
	},
	{
		value: 'auto',
		label: 'Auto',
		short: 'Auto',
		hint: 'Runs safe actions on its own, asks before risky ones'
	},
	{
		value: 'full-access',
		label: 'Full access',
		short: 'Full access',
		hint: 'Never asks for approval'
	}
];

const isAutonomy = (v: unknown): v is CodingAutonomy => AUTONOMY_OPTIONS.some((a) => a.value === v);

export const encodeCodingModel = (m: CodingModelRef) =>
	JSON.stringify([m.providerInstanceId, m.model]);

function readStored(): Stored {
	try {
		const raw = localStorage.getItem(STORAGE_KEY);
		const parsed: unknown = raw ? JSON.parse(raw) : null;
		return parsed && typeof parsed === 'object' ? (parsed as Stored) : {};
	} catch {
		return {};
	}
}

function writeStored(next: Stored) {
	try {
		localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
	} catch {
		// storage unavailable (private mode, quota) — selections just aren't remembered
	}
}

/** The checkout picked for each project (see `projectKey`): a branch name or LOCAL_CHECKOUT. */
type Checkouts = Record<string, string>;

function readCheckouts(): Checkouts {
	try {
		const raw = localStorage.getItem(CHECKOUTS_KEY);
		const parsed: unknown = raw ? JSON.parse(raw) : null;
		return parsed && typeof parsed === 'object' ? (parsed as Checkouts) : {};
	} catch {
		return {};
	}
}

/** Adds to what is saved now, so picks made in another tab are kept. */
function saveCheckout(key: string, value: string) {
	try {
		localStorage.setItem(CHECKOUTS_KEY, JSON.stringify({ ...readCheckouts(), [key]: value }));
	} catch {
		// storage unavailable (private mode, quota) — the pick just isn't remembered
	}
}

/** Per environment: its options and the branches of the projects picked there. */
type SavedOptions = Record<
	string,
	{ options: CodingOptions; branches: Record<string, BranchesResult> }
>;

function readSavedOptions(): SavedOptions {
	try {
		const raw = localStorage.getItem(CODING_OPTIONS_KEY);
		const parsed: unknown = raw ? JSON.parse(raw) : null;
		return parsed && typeof parsed === 'object' ? (parsed as SavedOptions) : {};
	} catch {
		return {};
	}
}

function updateSavedOptions(
	environmentId: string,
	update: (entry: SavedOptions[string] | undefined) => SavedOptions[string]
) {
	try {
		const saved = readSavedOptions();
		saved[environmentId] = update(saved[environmentId]);
		localStorage.setItem(CODING_OPTIONS_KEY, JSON.stringify(saved));
	} catch {
		// storage unavailable or full — offline drafts just fall back to the error
	}
}

const projectKey = (environmentId: string, projectId: string) => `${environmentId}\n${projectId}`;

async function errorMessage(res: Response, fallback: string): Promise<string> {
	const data = (await res.json().catch(() => null)) as { message?: string } | null;
	return data?.message ?? fallback;
}

export class CodingTaskState {
	readonly environments: CodingEnvironment[];

	environmentId = $state('');
	projectId = $state('');
	modelValue = $state('');
	branchValue = $state('');
	autonomy = $state<CodingAutonomy>('auto');
	/** True once the user picked autonomy explicitly (otherwise the environment default wins). */
	private autonomyChosen = false;
	/** Effort level of the selected model; empty when it has none or T3 names no default. */
	effortValue = $state('');
	/** The model and effort picked explicitly; null follows T3's default. */
	private modelChoice = $state.raw<CodingModelChoice | null>(null);
	/** True while `modelChoice` is a pick from before the user setting existed. */
	private legacyChoice = false;

	options = $state<CodingOptions | null>(null);
	optionsLoading = $state(false);
	optionsError = $state<string | null>(null);
	/**
	 * Why the environment can't be reached while `options` are the ones last
	 * loaded from it (see `offlineDrafts`): a task can then only be saved as a draft.
	 */
	offlineError = $state<string | null>(null);
	branches = $state<BranchesResult | null>(null);
	branchesLoading = $state(false);
	branchesError = $state<string | null>(null);

	private readonly stored: Stored;
	/** Explicit checkout picks, so each project starts with its own. */
	private readonly checkouts: Checkouts;
	/** False when editing a saved target (e.g. a coding agent): selections stay out of localStorage. */
	private readonly remember: boolean;
	/** Falls back to the options last loaded when the environment is unreachable. */
	private readonly offlineDrafts: boolean;
	/** The saved target's model sets the start, so T3's default effort doesn't apply to it. */
	private readonly fixedTarget: boolean;
	private readonly onModelChange: ((choice: CodingModelChoice | null) => void) | undefined;
	// Successful responses only; failures are retried on the next selection.
	private readonly optionsCache = new SvelteMap<string, CodingOptions>();
	private readonly branchesCache = new SvelteMap<string, BranchesResult>();
	/** Lets only the latest background branch refresh apply. */
	private branchesRefreshSeq = 0;

	/**
	 * `initial` starts from a saved target (a coding agent's) instead of the
	 * last selection. `remember` (default: true without `initial`) controls
	 * whether picks update the start page's remembered selection. `offlineDrafts`
	 * keeps the last loaded options usable while the environment is unreachable
	 * (the start page saves the task as a draft then). `defaultModel` is the
	 * user's default to start with (without `initial`), and `onModelChange` saves
	 * model and effort picks as the new one.
	 */
	constructor(
		environments: CodingEnvironment[],
		opts: {
			initial?: AgentCodingTarget | null;
			remember?: boolean;
			offlineDrafts?: boolean;
			defaultModel?: CodingModelChoice | null;
			onModelChange?: (choice: CodingModelChoice | null) => void;
		} = {}
	) {
		this.environments = environments;
		const initial = opts.initial;
		this.remember = opts.remember ?? !initial;
		this.offlineDrafts = opts.offlineDrafts ?? false;
		this.fixedTarget = !!initial;
		this.onModelChange = opts.onModelChange;
		this.stored = initial
			? {
					environmentId: initial.environmentId,
					projectId: initial.projectId,
					modelChoice: { providerInstanceId: initial.providerInstanceId, model: initial.model },
					autonomyChoice: initial.autonomy,
					branch:
						initial.workspaceMode === 'local' ? LOCAL_CHECKOUT : (initial.baseBranch ?? undefined)
				}
			: readStored();
		this.checkouts = initial ? {} : readCheckouts();
		if (isAutonomy(this.stored.autonomyChoice)) {
			this.autonomy = this.stored.autonomyChoice;
			this.autonomyChosen = true;
		}
		const choice = this.stored.modelChoice;
		if (!initial && opts.defaultModel) {
			this.modelChoice = opts.defaultModel;
		} else if (choice?.providerInstanceId && choice.model) {
			this.modelChoice = {
				provider: '',
				providerInstanceId: choice.providerInstanceId,
				model: choice.model,
				effort: initial?.effort?.value ?? null
			};
			this.legacyChoice = !initial;
		}
	}

	readonly environment = $derived.by(() =>
		this.environments.find((e) => e.id === this.environmentId)
	);
	readonly project = $derived(this.options?.projects.find((p) => p.id === this.projectId) ?? null);
	readonly isRepo = $derived(
		this.branches ? this.branches.isRepo : (this.project?.isGitRepo ?? false)
	);
	/** Default/main line first, then the checked-out branch, then the rest as T3 listed them. */
	readonly branchList = $derived.by((): CodingBranch[] => {
		if (this.branches) {
			const hasDefault = this.branches.branches.some((b) => b.isDefault);
			const rank = (b: CodingBranch) =>
				b.isDefault || (!hasDefault && (b.name === 'main' || b.name === 'master'))
					? 0
					: b.current
						? 1
						: 2;
			return this.branches.branches
				.map((b, i) => ({ b, i }))
				.sort((x, y) => rank(x.b) - rank(y.b) || x.i - y.i)
				.map(({ b }) => b);
		}
		return this.project?.defaultBranch
			? [{ name: this.project.defaultBranch, isDefault: true, current: false }]
			: [];
	});
	readonly selectedModel = $derived(
		this.options?.models.find((m) => encodeCodingModel(m) === this.modelValue) ?? null
	);
	/** False when the picked model isn't offered here, so T3's default stands in. */
	readonly choiceAvailable = $derived(
		!this.modelChoice || findChosenModel(this.options?.models ?? [], this.modelChoice) !== null
	);
	readonly modelGroups = $derived.by(() => {
		const groups: { label: string; models: CodingModelOption[] }[] = [];
		for (const model of this.options?.models ?? []) {
			let group = groups.find((g) => g.label === model.providerLabel);
			if (!group) {
				group = { label: model.providerLabel, models: [] };
				groups.push(group);
			}
			group.models.push(model);
		}
		return groups;
	});
	readonly autonomyOption = $derived(
		AUTONOMY_OPTIONS.find((a) => a.value === this.autonomy) ?? AUTONOMY_OPTIONS[0]
	);

	readonly draft = $derived.by((): CodingTaskDraft | null => {
		if (!this.environmentId || !this.project || !this.selectedModel || !this.branchValue) {
			return null;
		}
		const local = this.branchValue === LOCAL_CHECKOUT;
		const effortOption = this.selectedModel.effort;
		return {
			environmentId: this.environmentId,
			projectId: this.project.id,
			providerInstanceId: this.selectedModel.providerInstanceId,
			model: this.selectedModel.model,
			...(effortOption && this.effortValue
				? { effort: { id: effortOption.id, value: this.effortValue } }
				: {}),
			autonomy: this.autonomy,
			workspaceMode: local ? 'local' : 'worktree',
			...(local ? {} : { baseBranch: this.branchValue })
		};
	});

	/** The environment is unreachable but its last loaded options are shown. */
	readonly offline = $derived(this.offlineError !== null);

	/** Why the task can't start yet, for the send button's tooltip. */
	readonly blocker = $derived.by((): string | null => {
		if (this.optionsLoading) return 'Connecting to the coding environment…';
		if (this.optionsError) return 'The coding environment is unreachable';
		if (!this.options) return 'Choose a coding environment';
		if (this.options.projects.length === 0) return 'Create or clone a project first';
		if (!this.project) return 'Choose a project';
		if (this.options.models.length === 0) {
			return 'No coding agents are set up on this environment';
		}
		if (!this.selectedModel) return 'Choose a model';
		if (this.branchesLoading) return 'Loading branches…';
		return null;
	});

	/** T3's default model for this project (override, project setting, then server-wide). */
	readonly defaultModel = $derived(
		this.project?.defaultModel ?? this.options?.defaultModel ?? null
	);

	/** T3's own default for this project (project override, else the environment's). */
	readonly defaultAutonomy = $derived(
		this.project?.defaultAutonomy ?? this.options?.defaultAutonomy ?? null
	);

	/** Restores the last selection (or the first environment). Call once on mount. */
	init(): void {
		const initial =
			this.environments.find((e) => e.id === this.stored.environmentId) ?? this.environments[0];
		if (initial) void this.selectEnvironment(initial.id);
	}

	/** Picking T3's default again goes back to following it (also for other projects). */
	setAutonomy(value: CodingAutonomy): void {
		this.autonomy = value;
		this.autonomyChosen = value !== this.defaultAutonomy;
		this.persist();
	}

	/** Keeps the picked effort level, where the new model has it. */
	setModel(value: string): void {
		const picked = this.options?.models.find((m) => encodeCodingModel(m) === value);
		if (picked)
			this.choose(picked, this.choiceAvailable ? (this.modelChoice?.effort ?? null) : null);
	}

	setEffort(value: string): void {
		if (this.selectedModel) this.choose(this.selectedModel, value);
	}

	/** Goes back to following T3's default model and effort. */
	resetModel(): void {
		this.applyChoice(null);
	}

	private choose(model: CodingModelOption, effort: string | null): void {
		this.applyChoice({
			provider: model.provider,
			providerInstanceId: model.providerInstanceId,
			model: model.model,
			effort
		});
	}

	private applyChoice(choice: CodingModelChoice | null): void {
		this.modelChoice = choice;
		this.legacyChoice = false;
		this.applyModel();
		this.onModelChange?.(choice);
		this.persist();
	}

	setBranch(value: string): void {
		this.branchValue = value;
		const key = projectKey(this.environmentId, this.projectId);
		this.checkouts[key] = value;
		if (this.remember) saveCheckout(key, value);
		this.persist();
	}

	async selectEnvironment(id: string, opts: { refresh?: boolean; projectId?: string } = {}) {
		this.environmentId = id;
		this.options = null;
		this.optionsLoading = false;
		this.optionsError = null;
		this.offlineError = null;
		this.projectId = '';
		this.modelValue = '';
		this.branches = null;
		this.branchValue = '';
		if (!id) return;
		if (opts.refresh) this.optionsCache.delete(id);
		let result = this.optionsCache.get(id);
		let offlineError: string | null = null;
		if (!result) {
			this.optionsLoading = true;
			try {
				const res = await fetch(`/api/coding/options?environmentId=${encodeURIComponent(id)}`);
				if (!res.ok) throw new Error(await errorMessage(res, 'Could not reach the environment'));
				const loaded = (await res.json()) as CodingOptions;
				result = loaded;
				this.optionsCache.set(id, loaded);
				if (this.offlineDrafts) {
					updateSavedOptions(id, (entry) => ({ options: loaded, branches: entry?.branches ?? {} }));
				}
			} catch (e) {
				const message = e instanceof Error ? e.message : 'Could not reach the environment';
				result = this.offlineDrafts ? readSavedOptions()[id]?.options : undefined;
				if (!result) {
					if (this.environmentId === id) this.optionsError = message;
					return;
				}
				offlineError = message;
			} finally {
				if (this.environmentId === id) this.optionsLoading = false;
			}
		}
		if (this.environmentId !== id) return;
		this.offlineError = offlineError;
		this.options = result;

		const stored = this.stored;
		const remembered = stored.environmentId === id;
		this.applyDefaults();

		const wanted = opts.projectId ?? (remembered ? stored.projectId : undefined);
		const nextProject = result.projects.find((p) => p.id === wanted) ?? result.projects[0];
		if (nextProject) await this.selectProject(nextProject.id);
	}

	async selectProject(id: string) {
		const envId = this.environmentId;
		this.projectId = id;
		this.branchesRefreshSeq++;
		this.branches = null;
		this.branchesLoading = false;
		this.branchesError = null;
		this.branchValue = '';
		if (!id || !envId) return;
		this.applyDefaults();
		let result =
			id === NO_PROJECT_ID
				? { isRepo: false, branches: [] }
				: this.offline
					? readSavedOptions()[envId]?.branches[id]
					: this.branchesCache.get(projectKey(envId, id));
		// Offline without saved branches: the project's default branch stands in.
		if (!result && this.offline) {
			this.applyDefaults();
			this.branchValue = this.pickBranch(id);
			return;
		}
		if (!result) {
			this.branchesLoading = true;
			try {
				result = await this.fetchBranches(envId, id);
			} catch (e) {
				if (this.projectId === id && this.environmentId === envId) {
					this.branchesError = e instanceof Error ? e.message : 'Could not load branches';
					this.applyDefaults();
					this.branchValue = this.pickBranch(id);
					this.persist();
				}
				return;
			} finally {
				if (this.projectId === id && this.environmentId === envId) this.branchesLoading = false;
			}
		}
		if (this.projectId !== id || this.environmentId !== envId) return;
		this.branches = result;
		this.applyDefaults();
		this.branchValue = this.pickBranch(id);
		this.persist();
	}

	/**
	 * Fetches the current project's branches again (e.g. when the branch picker
	 * opens, so new branches show up). After a failure this retries visibly;
	 * otherwise the list stays usable and updates in place, keeping the
	 * selected branch while it still exists.
	 */
	async refreshBranches(): Promise<void> {
		const envId = this.environmentId;
		const id = this.projectId;
		if (!envId || !id || id === NO_PROJECT_ID || this.branchesLoading || this.offline) return;
		this.branchesCache.delete(projectKey(envId, id));
		if (this.branchesError || !this.branches) return this.selectProject(id);
		const seq = ++this.branchesRefreshSeq;
		let result: BranchesResult;
		try {
			result = await this.fetchBranches(envId, id);
		} catch {
			return; // the list already shown is still the best we have
		}
		if (seq !== this.branchesRefreshSeq || this.projectId !== id || this.environmentId !== envId) {
			return;
		}
		this.branches = result;
		const value = this.branchValue;
		if (value !== LOCAL_CHECKOUT && !this.branchList.some((b) => b.name === value)) {
			this.branchValue = this.pickBranch(id);
			this.persist();
		}
	}

	/** Loads (and caches) a project's branches; throws with a user-facing message. */
	private async fetchBranches(envId: string, projectId: string): Promise<BranchesResult> {
		const query = `environmentId=${encodeURIComponent(envId)}&projectId=${encodeURIComponent(projectId)}`;
		const res = await fetch(`/api/coding/branches?${query}`);
		if (!res.ok) throw new Error(await errorMessage(res, 'Could not load branches'));
		const result = (await res.json()) as BranchesResult;
		this.branchesCache.set(projectKey(envId, projectId), result);
		const options = this.optionsCache.get(envId);
		if (this.offlineDrafts && options) {
			updateSavedOptions(envId, (entry) => ({
				options: entry?.options ?? options,
				branches: { ...entry?.branches, [projectId]: result }
			}));
		}
		return result;
	}

	/** Reloads the environment's projects and selects `projectId` (e.g. one just created). */
	async reloadAndSelect(projectId: string) {
		await this.selectEnvironment(this.environmentId, { refresh: true, projectId });
	}

	private pickBranch(forProject: string): string {
		if (!this.isRepo) return LOCAL_CHECKOUT;
		const list = this.branchList;
		const stored = this.stored;
		const isLast = stored.environmentId === this.environmentId && stored.projectId === forProject;
		const wanted =
			this.checkouts[projectKey(this.environmentId, forProject)] ??
			(isLast ? stored.branch : undefined);
		if (wanted && (wanted === LOCAL_CHECKOUT || list.some((b) => b.name === wanted))) {
			return wanted;
		}
		// Follow the environment's preference for new threads when it has one.
		const workspaceMode =
			this.project?.defaultWorkspaceMode ?? this.options?.defaultWorkspaceMode ?? null;
		if (workspaceMode === 'local') return LOCAL_CHECKOUT;
		const preferred =
			list.find((b) => b.isDefault) ??
			list.find((b) => b.name === this.project?.defaultBranch) ??
			list.find((b) => b.current) ??
			list[0];
		return preferred?.name ?? LOCAL_CHECKOUT;
	}

	/**
	 * Until the user picks their own, use T3's defaults for the current
	 * project (or the environment, before a project is selected).
	 */
	private applyDefaults(): void {
		if (!this.autonomyChosen && this.defaultAutonomy) this.autonomy = this.defaultAutonomy;

		this.applyModel();

		// A pick remembered by this browser becomes the user's default.
		if (this.legacyChoice && this.onModelChange && this.selectedModel && this.choiceAvailable) {
			const { provider, providerInstanceId, model } = this.selectedModel;
			this.modelChoice = { provider, providerInstanceId, model, effort: null };
			this.legacyChoice = false;
			// Not persisted here: the remembered project is still to be restored.
			this.onModelChange(this.modelChoice);
		}
	}

	/** Selects the picked model and effort, or T3's defaults where they don't apply. */
	private applyModel(): void {
		const models = this.options?.models ?? [];
		const t3Default = this.defaultModel;
		const chosen = this.modelChoice && findChosenModel(models, this.modelChoice);
		const model =
			chosen ??
			(t3Default && models.find((m) => encodeCodingModel(m) === encodeCodingModel(t3Default))) ??
			models[0];
		this.modelValue = model ? encodeCodingModel(model) : '';

		const isT3Default =
			!!model && !!t3Default && encodeCodingModel(model) === encodeCodingModel(t3Default);
		const wanted = [
			chosen ? this.modelChoice?.effort : null,
			isT3Default && !this.fixedTarget ? t3Default.effort : null,
			model?.effort?.default
		];
		this.effortValue =
			wanted.find((v) => !!v && model?.effort?.levels.some((l) => l.value === v)) ?? '';
	}

	private persist(): void {
		const next: Stored = {
			environmentId: this.environmentId || undefined,
			projectId: this.projectId || undefined,
			// Kept until an environment that offers it turns it into the user setting.
			modelChoice: this.legacyChoice ? this.stored.modelChoice : undefined,
			autonomyChoice: this.autonomyChosen ? this.autonomy : undefined,
			branch: this.branchValue || undefined
		};
		Object.assign(this.stored, next);
		if (this.remember) writeStored(next);
	}
}
