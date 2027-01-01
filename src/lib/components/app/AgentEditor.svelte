<script lang="ts">
	import { goto, invalidateAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { toast } from 'svelte-sonner';
	import { Input } from '$lib/components/ui/input/index.js';
	import { Label } from '$lib/components/ui/label/index.js';
	import { Switch } from '$lib/components/ui/switch/index.js';
	import MarkdownEditor from './MarkdownEditor.svelte';
	import * as Select from '$lib/components/ui/select/index.js';
	import SettingsRow from '$lib/components/app/settings/SettingsRow.svelte';
	import SettingsSection from '$lib/components/app/settings/SettingsSection.svelte';
	import BotIcon from '@lucide/svelte/icons/bot';
	import CalendarClockIcon from '@lucide/svelte/icons/calendar-clock';
	import CodeXmlIcon from '@lucide/svelte/icons/code-xml';
	import HandIcon from '@lucide/svelte/icons/hand';
	import IdCardIcon from '@lucide/svelte/icons/id-card';
	import MessageCircleIcon from '@lucide/svelte/icons/message-circle';
	import ScrollTextIcon from '@lucide/svelte/icons/scroll-text';
	import Settings2Icon from '@lucide/svelte/icons/settings-2';
	import SparklesIcon from '@lucide/svelte/icons/sparkles';
	import WebhookIcon from '@lucide/svelte/icons/webhook';
	import WrenchIcon from '@lucide/svelte/icons/wrench';
	import ZapIcon from '@lucide/svelte/icons/zap';
	import { EVENT_LABELS } from '$lib/agent-labels.js';
	import { triggerSentence } from '$lib/agent-display.js';
	import { describeCron, parseCron } from '$lib/cron.js';
	import { cn } from '$lib/utils.js';
	import { guardUnsavedChanges, isSaveShortcut, missingHint } from '$lib/form-guards.js';
	import ModelSelect from '$lib/components/app/ModelSelect.svelte';
	import CodingContextBar from '$lib/components/app/CodingContextBar.svelte';
	import CodingEffortSelect from '$lib/components/app/CodingEffortSelect.svelte';
	import CodingModelSelect from '$lib/components/app/CodingModelSelect.svelte';
	import CronScheduleInput from '$lib/components/app/CronScheduleInput.svelte';
	import ToolAllowlist from '$lib/components/app/ToolAllowlist.svelte';
	import FormFooter from '$lib/components/app/FormFooter.svelte';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import LockIcon from '@lucide/svelte/icons/lock';
	import { modelValueTrusted, PRIVATE_DATA_OFF, trustedProviderIds } from '$lib/private-data.js';
	import { untrack } from 'svelte';
	import { getDefaultCodingModel } from '$lib/state/default-coding-model.svelte.js';
	import { CodingTaskState } from '$lib/state/coding-task.svelte.js';
	import type { CodingEnvironment } from '$lib/coding-environments.js';
	import type { TimeFormat } from '$lib/user-settings.js';
	import type {
		Agent,
		AgentCanAsk,
		AgentEventName,
		AgentTriggerType,
		ModelMapping,
		PickerModelGroup,
		PrivateDataStatus,
		ToolInfo
	} from '$lib/types.js';
	import { AGENT_ALERT_MODES, type AgentAlertMode } from '$lib/agent-alerts.js';
	import { AGENT_CAN_ASK_VALUES, AGENT_EVENT_NAMES } from '$lib/types.js';

	let {
		agent,
		groups,
		mappings = [],
		tools,
		codingEnvironments = [],
		timeFormat = '24h',
		timeZone = 'UTC',
		readonly = false,
		privateData = PRIVATE_DATA_OFF,
		onreset
	}: {
		agent: Agent | null;
		groups: PickerModelGroup[];
		mappings?: ModelMapping[];
		/** Undefined while they're still loading. */
		tools: ToolInfo[] | undefined;
		codingEnvironments?: CodingEnvironment[];
		timeFormat?: TimeFormat;
		/** IANA zone the scheduler runs in. */
		timeZone?: string;
		readonly?: boolean;
		/** The app shell's private-data switches: the Private agent switch follows them. */
		privateData?: PrivateDataStatus;
		/** Discard edits by remounting the editor from the saved agent (resets the coding target too). */
		onreset?: () => void;
	} = $props();

	const allTriggerTypes: AgentTriggerType[] = ['persona', 'schedule', 'http', 'manual', 'event'];

	// Coding agents: each run is a T3 coding task with the saved target. Built-in
	// agents never are, and the option only shows when there is somewhere to run.
	// svelte-ignore state_referenced_locally
	const savedTarget = agent?.codingTarget ?? null;
	// svelte-ignore state_referenced_locally
	const canCode = !readonly && (codingEnvironments.length > 0 || savedTarget !== null);
	// svelte-ignore state_referenced_locally
	const targetEnvironmentMissing =
		savedTarget !== null && !codingEnvironments.some((e) => e.id === savedTarget.environmentId);
	let runsOn = $state<'model' | 'coding'>(savedTarget ? 'coding' : 'model');
	const coding = $derived(runsOn === 'coding');
	const codingTask = new CodingTaskState(
		untrack(() => codingEnvironments),
		{ initial: savedTarget, remember: false, defaultModel: getDefaultCodingModel()?.current }
	);
	let codingInitialized = false;
	$effect(() => {
		if (coding && !codingInitialized) {
			codingInitialized = true;
			untrack(() => codingTask.init());
		}
	});

	const triggerTypes = $derived(
		coding ? allTriggerTypes.filter((t) => t !== 'persona') : allTriggerTypes
	);

	function setRunsOn(value: 'model' | 'coding') {
		runsOn = value;
		if (value === 'coding' && form.triggerType === 'persona') form.triggerType = 'manual';
	}

	// svelte-ignore state_referenced_locally
	let form = $state({
		name: agent?.name ?? '',
		description: agent?.description ?? '',
		systemPrompt: agent?.systemPrompt ?? '',
		modelValue: agent?.providerId && agent?.modelId ? `${agent.providerId}/${agent.modelId}` : '',
		triggerType: (agent?.triggerType ?? 'manual') as AgentTriggerType,
		// Switching to a schedule starts from every day at 9:00.
		cron: agent?.triggerConfig.cron || '0 9 * * *',
		event: (agent?.triggerConfig.event ?? 'skill.created') as AgentEventName,
		every: String(agent?.triggerConfig.every ?? 1) as string | number,
		instructions: agent?.triggerConfig.instructions ?? '',
		restrictTools: agent?.toolAllowlist != null,
		allowlist: [...(agent?.toolAllowlist ?? [])],
		maxSteps: (agent?.maxSteps?.toString() ?? '') as string | number,
		// New agents may ask by default; existing ones keep what they saved.
		canAsk: (agent?.canAsk ?? 'any') as AgentCanAsk,
		alertMode: (agent?.alertMode ?? 'decides') as AgentAlertMode,
		enabled: agent?.enabled ?? true,
		private: agent?.private ?? false
	});

	// Private agents: their runs are private chats, so only trusted models run them.
	// Coding agents run on a T3 machine and can't be private.
	const showPrivate = $derived(privateData.enabled && !coding);
	const isPrivate = $derived(showPrivate && form.private);
	// Turning it on needs a trusted provider; an agent that already is private can always be turned off.
	const privateLocked = $derived(readonly || (!privateData.available && !form.private));
	const untrustedModel = $derived(
		isPrivate &&
			form.modelValue !== '' &&
			!modelValueTrusted(form.modelValue, trustedProviderIds(groups), mappings)
	);

	let busy = $state(false);

	// Why the save button is disabled, shown next to it.
	const missing = $derived.by(() => {
		const hint = missingHint(
			[
				!form.name.trim() && 'a name',
				!form.systemPrompt.trim() && (coding ? 'a task' : 'a system prompt'),
				form.triggerType === 'schedule' && !form.cron.trim() && 'a schedule'
			],
			agent ? 'save' : 'create'
		);
		if (hint) return hint;
		const maxSteps = String(form.maxSteps ?? '').trim();
		if (!coding && maxSteps !== '' && !isIntIn(maxSteps, 1, 100))
			return 'Max steps must be a whole number from 1 to 100.';
		if (form.triggerType === 'event' && !isIntIn(String(form.every ?? '').trim(), 1, 1000))
			return 'The occurrence interval must be a whole number from 1 to 1000.';
		if (coding && !codingTask.draft) return codingTask.blocker ?? 'Choose where it runs.';
		if (untrustedModel) return 'Pick a trusted model for a private agent.';
		return null;
	});

	function isIntIn(raw: string, min: number, max: number): boolean {
		const value = Number(raw);
		return raw !== '' && Number.isInteger(value) && value >= min && value <= max;
	}

	// The form as loaded or last saved, to tell unsaved edits apart.
	const snapshot = () => JSON.stringify([$state.snapshot(form), runsOn]);
	let baseline = $state(snapshot());
	// The coding target fills in asynchronously; its baseline is the first draft seen.
	const targetSnapshot = () => (coding ? JSON.stringify(codingTask.draft ?? null) : 'null');
	let targetBaseline = $state<string | null>(null);
	$effect(() => {
		if (targetBaseline === null && (!coding || codingTask.draft))
			targetBaseline = untrack(targetSnapshot);
	});
	const dirty = $derived(
		!readonly &&
			(snapshot() !== baseline || (targetBaseline !== null && targetSnapshot() !== targetBaseline))
	);
	const canSave = $derived(!busy && !missing && (!agent || dirty));
	guardUnsavedChanges(() => dirty);

	function discardChanges() {
		if (onreset) {
			onreset();
			return;
		}
		const [savedForm, savedRunsOn] = JSON.parse(baseline) as [typeof form, typeof runsOn];
		Object.assign(form, savedForm);
		runsOn = savedRunsOn;
	}

	function onKeydown(event: KeyboardEvent) {
		if (readonly || !isSaveShortcut(event)) return;
		event.preventDefault();
		if (canSave) void save();
	}

	const triggerHelp = $derived(
		{
			persona: 'Pick it in the chat top bar to talk to it.',
			schedule: 'Runs automatically on a repeating schedule.',
			http: 'Runs when another service calls its endpoint.',
			manual: 'Runs only when you start it.',
			event: 'Runs when something happens in Chatty.'
		}[form.triggerType]
	);

	// The trigger choices, in the order people reach for them.
	const TRIGGER_OPTIONS: {
		value: AgentTriggerType;
		label: string;
		hint: string;
		icon: typeof BotIcon;
	}[] = [
		{ value: 'manual', label: 'Manual', hint: 'When you start it', icon: HandIcon },
		{ value: 'schedule', label: 'Schedule', hint: 'On a timetable', icon: CalendarClockIcon },
		{ value: 'event', label: 'Event', hint: 'When something happens', icon: ZapIcon },
		{ value: 'http', label: 'HTTP', hint: 'Called by a service', icon: WebhookIcon },
		{ value: 'persona', label: 'Persona', hint: 'You chat with it', icon: MessageCircleIcon }
	];
	const triggerOptions = $derived(TRIGGER_OPTIONS.filter((o) => triggerTypes.includes(o.value)));
	const TriggerIcon = $derived(
		TRIGGER_OPTIONS.find((o) => o.value === form.triggerType)?.icon ?? HandIcon
	);

	// The trigger as currently set, in one plain sentence.
	const scheduleValid = $derived.by(() => {
		const cron = form.cron.trim();
		return !!cron && (parseCron(cron) !== null || describeCron(cron, timeFormat) !== null);
	});
	const triggerPreview = $derived(
		form.triggerType === 'schedule' && !scheduleValid
			? 'Not a valid schedule yet'
			: triggerSentence(
					{
						triggerType: form.triggerType,
						cron: form.cron.trim(),
						event: form.event,
						every: isIntIn(String(form.every ?? '').trim(), 1, 1000) ? Number(form.every) : 1
					},
					timeFormat
				)
	);

	const CAN_ASK_OPTIONS: Record<AgentCanAsk, { label: string; description: string }> = {
		never: { label: 'Never', description: 'Runs stay in the background.' },
		approvals: { label: 'Only for approvals', description: 'Asks before risky actions.' },
		any: { label: 'Any time', description: 'Asks whenever it needs your input.' }
	};

	const ALERT_OPTIONS: Record<AgentAlertMode, { label: string; description: string }> = {
		every: { label: 'After every run', description: 'You hear about each finished run.' },
		decides: {
			label: 'When it matters',
			description:
				'The agent decides after each run. Say in its instructions what is worth an alert.'
		},
		problems: { label: 'Only problems', description: 'Finished runs stay quiet.' }
	};

	// Read-only (built-in) values sit on a quiet fill instead of looking like empty inputs.
	const readonlyField = 'read-only:border-transparent read-only:bg-muted/50 read-only:shadow-none';
	const readonlySelect =
		'disabled:border-transparent disabled:bg-muted/50 disabled:opacity-100 disabled:shadow-none [&>svg:last-child]:hidden';

	// Coding agents ask inside their coding task, and personas don't run on their own.
	const showCanAsk = $derived(!coding && form.triggerType !== 'persona');
	const showAlerts = $derived(form.triggerType !== 'persona');

	const availableToolNames = $derived(new Set(tools?.map((t) => t.name)));
	const allowedToolCount = $derived(form.allowlist.filter((n) => availableToolNames.has(n)).length);

	async function save() {
		// `missing` already explains anything invalid next to the disabled button.
		if (!canSave) return;
		const draft = codingTask.draft;
		const maxStepsRaw = String(form.maxSteps ?? '').trim();
		// Coding agents hide Max steps, so a leftover value there is ignored.
		const maxSteps = coding || maxStepsRaw === '' ? null : Number(maxStepsRaw);
		const every = form.triggerType === 'event' ? Number(String(form.every ?? '').trim()) : null;
		busy = true;
		try {
			const [providerId, ...rest] = form.modelValue.split('/');
			const body = {
				name: form.name.trim(),
				description: form.description.trim(),
				systemPrompt: form.systemPrompt,
				providerId: form.modelValue ? providerId : null,
				modelId: form.modelValue ? rest.join('/') : null,
				skillNames: agent?.skillNames ?? [],
				toolAllowlist: form.restrictTools ? form.allowlist : null,
				triggerType: form.triggerType,
				triggerConfig:
					form.triggerType === 'schedule'
						? {
								cron: form.cron.trim(),
								...(form.instructions.trim() ? { instructions: form.instructions.trim() } : {})
							}
						: form.triggerType === 'persona'
							? {}
							: form.triggerType === 'event'
								? {
										event: form.event,
										every: every ?? 1,
										...(form.instructions.trim() ? { instructions: form.instructions.trim() } : {})
									}
								: { instructions: form.instructions.trim() },
				maxSteps,
				// Left out when hidden, so the server keeps (or defaults) the value.
				canAsk: showCanAsk ? form.canAsk : undefined,
				alertMode: showAlerts ? form.alertMode : undefined,
				// Existing agents toggle from the header; sending the form copy would undo that.
				...(agent ? {} : { enabled: form.enabled }),
				// Only sent while the feature is on; coding agents are never private.
				...(privateData.enabled ? { private: !coding && form.private } : {}),
				codingTarget:
					coding && draft
						? { ...draft, baseBranch: draft.baseBranch ?? null }
						: savedTarget
							? null
							: undefined
			};
			const res = await fetch(agent ? `/api/agents/${agent.id}` : '/api/agents', {
				method: agent ? 'PATCH' : 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify(body)
			});
			if (!res.ok) {
				const payload = (await res.json().catch(() => null)) as { message?: string } | null;
				throw new Error(payload?.message ?? `Request failed (${res.status})`);
			}
			// Saved: leaving is no longer losing anything.
			baseline = snapshot();
			targetBaseline = targetSnapshot();
			if (agent) {
				toast.success('Agent saved');
				await invalidateAll();
				// The saved coding target is read once at mount; remount only when it
				// may have changed, so ordinary saves keep focus and scroll.
				if (coding || savedTarget) onreset?.();
			} else {
				toast.success('Agent created');
				// Reload the list: data preloaded earlier (e.g. hovering the back link)
				// predates the new agent.
				await goto(resolve('agents'), { refreshAll: true });
			}
		} catch (e) {
			toast.error(e instanceof Error ? e.message : 'Failed to save agent');
		} finally {
			busy = false;
		}
	}
</script>

<svelte:window onkeydown={onKeydown} />

<!-- A section's glyph: a small tile before its title. -->
{#snippet glyph(Icon: typeof BotIcon)}
	<span
		class="flex size-7 shrink-0 items-center justify-center rounded-lg bg-muted text-foreground/70 ring-1 ring-border/70 ring-inset"
		aria-hidden="true"
	>
		<Icon class="size-4" />
	</span>
{/snippet}

<div class="flex flex-col gap-5">
	<SettingsSection
		title="Identity"
		description="How the agent shows up in the list and to other agents."
	>
		{#snippet icon()}{@render glyph(IdCardIcon)}{/snippet}
		{#if canCode}
			<SettingsRow
				label="Runs on"
				labelId="agent-runs-on-label"
				description="A Chatty model with Chatty's tools, or a coding agent working in a repository on a T3 Code environment."
				stack
			>
				<div
					class="grid w-full grid-cols-2 rounded-lg border bg-muted/40 p-0.5 sm:inline-grid sm:w-auto"
					role="radiogroup"
					aria-label="Runs on"
				>
					{#each [{ value: 'model', label: 'Chatty model', icon: BotIcon }, { value: 'coding', label: 'Coding agent', icon: CodeXmlIcon }] as const as option (option.value)}
						<button
							type="button"
							role="radio"
							aria-checked={runsOn === option.value}
							class="flex h-9 items-center justify-center gap-2 rounded-md px-3 text-sm whitespace-nowrap transition-colors md:h-8 {runsOn ===
							option.value
								? 'bg-background font-medium text-foreground shadow-xs ring-1 ring-border'
								: 'text-muted-foreground hover:text-foreground'}"
							onclick={() => setRunsOn(option.value)}
						>
							<option.icon class="size-4" aria-hidden="true" />
							{option.label}
						</button>
					{/each}
				</div>
			</SettingsRow>
		{/if}
		<div class="flex flex-col gap-4">
			<div class="flex flex-col gap-2 sm:max-w-sm">
				<Label for="agent-name">Name</Label>
				<Input
					id="agent-name"
					bind:value={form.name}
					maxlength={100}
					{readonly}
					required
					class={readonlyField}
					placeholder="Research assistant"
				/>
			</div>
			<div class="flex flex-col gap-2">
				<Label for={readonly ? undefined : 'agent-description'} id="agent-description-label"
					>Description</Label
				>
				{#if readonly}
					<!-- Built-ins can't be edited; show the whole text instead of a clipped one-line field. -->
					<p
						id="agent-description"
						aria-labelledby="agent-description-label"
						class="min-h-9 rounded-lg bg-muted/50 px-3 py-2 text-sm text-pretty text-muted-foreground"
					>
						{form.description || 'No description'}
					</p>
				{:else}
					<Input
						id="agent-description"
						bind:value={form.description}
						maxlength={500}
						aria-describedby="agent-description-hint"
						placeholder="What this agent does"
					/>
					<p id="agent-description-hint" class="text-sm text-muted-foreground">
						Shown in the agent list and to other agents. The agent itself never sees it.
					</p>
				{/if}
			</div>
		</div>
	</SettingsSection>

	<SettingsSection
		title="Instructions"
		description={coding
			? 'The task every run starts with.'
			: 'Who it is, and what it does on each run.'}
	>
		{#snippet icon()}{@render glyph(ScrollTextIcon)}{/snippet}
		<div class="flex flex-col gap-2">
			<Label for="agent-system-prompt">
				{coding ? 'Task' : 'System prompt'}
			</Label>
			<MarkdownEditor
				id="agent-system-prompt"
				bind:value={form.systemPrompt}
				minHeight="12rem"
				maxlength={20000}
				{readonly}
				required
				aria-describedby="agent-system-prompt-hint"
				emptyPreview="The formatted prompt appears here."
				placeholder={coding
					? 'Update outdated dependencies, run the tests and open a pull request.'
					: 'You are a concise research assistant. Cite sources and keep answers short.'}
			/>
			<p id="agent-system-prompt-hint" class="text-sm text-muted-foreground">
				{coding
					? "Sent to the coding agent as the first message of every run, followed by the run's instructions."
					: form.triggerType === 'persona'
						? 'Standing rules: who it is and how it behaves in every chat.'
						: 'Standing rules: who it is and how it behaves, in every run and chat. Put the job itself in Run instructions.'}
			</p>
		</div>
		{#if form.triggerType !== 'persona'}
			<div class="flex flex-col gap-2 border-t border-border/60 pt-4">
				<Label for="agent-instructions">
					Run instructions <span class="font-normal text-muted-foreground">(optional)</span>
				</Label>
				<MarkdownEditor
					id="agent-instructions"
					bind:value={form.instructions}
					minHeight="5rem"
					maxlength={4000}
					{readonly}
					aria-describedby="agent-instructions-hint"
					emptyPreview="The formatted instructions appear here."
					placeholder={coding
						? 'e.g. Only touch the frontend packages this time.'
						: 'e.g. Summarise what changed since the last run.'}
				/>
				<p id="agent-instructions-hint" class="text-sm text-muted-foreground">
					{coding
						? 'Added after the task in each run.'
						: `The task for each run, sent as its first message. When empty, the agent is just told “Execute your task now. Trigger: ${form.triggerType}.”`}
				</p>
			</div>
		{/if}
	</SettingsSection>

	<SettingsSection title="When it runs" description="What starts the agent.">
		{#snippet icon()}{@render glyph(CalendarClockIcon)}{/snippet}
		<!-- The trigger as set, in one plain sentence; it follows every change below. -->
		<div
			class="flex min-w-0 items-center gap-3 rounded-xl border border-border/70 bg-muted/40 p-3"
			data-testid="agent-trigger-preview"
		>
			<span
				class="flex size-9 shrink-0 items-center justify-center rounded-lg bg-background text-foreground/80 shadow-xs ring-1 ring-border/70"
				aria-hidden="true"
			>
				<TriggerIcon class="size-4" />
			</span>
			<div class="flex min-w-0 flex-col" aria-live="polite">
				<p
					class={cn(
						'text-sm font-medium',
						form.triggerType === 'schedule' && !scheduleValid && 'text-muted-foreground'
					)}
				>
					{triggerPreview}
				</p>
				<p class="text-xs text-muted-foreground">
					{triggerHelp}{#if form.triggerType === 'schedule'}
						<span aria-hidden="true"> · </span><span class="whitespace-nowrap"
							>Server time, {timeZone}</span
						>{/if}
				</p>
			</div>
		</div>

		{#if !readonly}
			<fieldset class="flex flex-col gap-2">
				<legend class="sr-only">Trigger type</legend>
				<div class="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
					{#each triggerOptions as option (option.value)}
						<label
							class={cn(
								'flex cursor-pointer flex-col gap-1 rounded-xl border p-3 transition-[border-color,background-color,box-shadow]',
								'has-[input:focus-visible]:ring-2 has-[input:focus-visible]:ring-ring',
								form.triggerType === option.value
									? 'border-foreground/40 bg-accent/60 shadow-xs'
									: 'border-border/70 hover:border-foreground/20 hover:bg-accent/30'
							)}
						>
							<input
								type="radio"
								name="agent-trigger"
								class="sr-only"
								value={option.value}
								bind:group={form.triggerType}
							/>
							<span class="flex items-center gap-2 text-sm font-medium">
								<option.icon
									class={cn(
										'size-4 shrink-0',
										form.triggerType === option.value ? 'text-foreground' : 'text-muted-foreground'
									)}
									aria-hidden="true"
								/>
								{option.label}
							</span>
							<span class="text-xs leading-4 text-muted-foreground">{option.hint}</span>
						</label>
					{/each}
				</div>
			</fieldset>
		{/if}

		{#if form.triggerType === 'schedule'}
			<div class="flex flex-col gap-4 border-t border-border/60 pt-4">
				<CronScheduleInput
					bind:value={form.cron}
					{timeFormat}
					{timeZone}
					{readonly}
					showSummary={false}
				/>
			</div>
		{:else if form.triggerType === 'event'}
			<div class="flex flex-col gap-4 border-t border-border/60 pt-4">
				<SettingsRow label="Event" stack>
					<Select.Root type="single" bind:value={form.event} disabled={readonly}>
						<Select.Trigger
							class="w-full sm:w-72 {readonly ? readonlySelect : ''}"
							aria-label="Event"
						>
							{EVENT_LABELS[form.event]}
						</Select.Trigger>
						<Select.Content>
							{#each AGENT_EVENT_NAMES as option (option)}
								<Select.Item value={option}>{EVENT_LABELS[option]}</Select.Item>
							{/each}
						</Select.Content>
					</Select.Root>
				</SettingsRow>
				<SettingsRow
					label="Run on every Nth occurrence"
					for="agent-every"
					description={readonly
						? 'How many matching events pass between runs.'
						: 'Set to 1 to run on every event, 5 to run on every fifth.'}
					stack
				>
					<Input
						id="agent-every"
						type="number"
						min={1}
						max={1000}
						bind:value={form.every}
						{readonly}
						class="w-full sm:w-28 {readonlyField}"
					/>
				</SettingsRow>
			</div>
		{:else if form.triggerType === 'http'}
			<div class="flex flex-col gap-2 border-t border-border/60 pt-4 text-sm text-muted-foreground">
				<p>
					Call this endpoint with an API key from
					<a
						class="underline underline-offset-4 hover:text-foreground"
						href={resolve('settings/api')}>API settings</a
					>.
					{#if coding}
						API-key runs of a coding agent always use the saved task; custom instructions are
						rejected.
					{/if}
				</p>
				<code
					class="w-fit max-w-full overflow-x-auto rounded-md bg-muted px-2 py-1 font-mono text-xs"
					>POST /api/agents/{agent?.id ?? '<id>'}/run</code
				>
			</div>
		{/if}
		<!-- Existing agents are turned on and off from the page header; only
			automatic triggers care about it. -->
		{#if !agent && (form.triggerType === 'schedule' || form.triggerType === 'event')}
			<SettingsRow
				label="Enabled"
				for="agent-enabled"
				description="Turn off to set it up now and start the runs later."
				class="border-t border-border/60 pt-4"
			>
				<Switch
					id="agent-enabled"
					checked={form.enabled}
					onCheckedChange={(v) => (form.enabled = v)}
				/>
			</SettingsRow>
		{/if}
	</SettingsSection>

	{#if coding}
		<SettingsSection title="Coding target" description="Where each run starts a coding task.">
			{#snippet icon()}{@render glyph(CodeXmlIcon)}{/snippet}
			{#if targetEnvironmentMissing}
				<p
					class="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
				>
					<TriangleAlertIcon class="mt-0.5 size-4 shrink-0" />
					The coding environment this agent ran on was removed or disabled. Runs fail until you choose
					another one.
				</p>
			{/if}
			<div class="flex flex-wrap items-center gap-2">
				<CodingModelSelect state={codingTask} disabled={readonly || busy} />
				<CodingEffortSelect state={codingTask} disabled={readonly || busy} />
				<CodingContextBar state={codingTask} disabled={readonly || busy} />
			</div>
			{#if !codingTask.draft && codingTask.blocker}
				<p class="text-sm text-muted-foreground">{codingTask.blocker}</p>
			{/if}
			<p class="text-sm text-muted-foreground">
				Runs start without anyone watching. With <span class="font-medium text-foreground"
					>Ask first</span
				>
				the run waits for your approval inside its coding task before running commands or editing.
			</p>
			{#if codingTask.autonomy === 'full-access'}
				<p
					class="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-700 dark:text-amber-400"
				>
					<TriangleAlertIcon class="mt-0.5 size-4 shrink-0" />
					Full access never asks: every run can run any command and change any file in the project without
					your approval.
				</p>
			{/if}
		</SettingsSection>
	{:else}
		<SettingsSection
			title="What it can use"
			description="The model it thinks with, and the tools and skills it can reach."
		>
			{#snippet icon()}{@render glyph(WrenchIcon)}{/snippet}
			{#if readonly}
				<SettingsRow label="Model" for="agent-model" stack>
					<Input
						id="agent-model"
						readonly
						class="w-full sm:w-72 {readonlyField}"
						value={form.modelValue
							? form.modelValue.split('/').slice(1).join('/')
							: 'Default chat model'}
					/>
				</SettingsRow>
			{:else}
				<SettingsRow label="Model" description="Which model the agent uses." stack>
					<ModelSelect
						{groups}
						{mappings}
						bind:value={form.modelValue}
						onselect={() => {}}
						noneValue=""
						noneLabel="Default chat model"
						privateOnly={isPrivate}
						privateNote="Private agent: trusted models only"
						class="w-full sm:w-72"
					/>
				</SettingsRow>
			{/if}
			{#if showPrivate}
				<SettingsRow label="Private agent" for="agent-private">
					{#snippet description()}
						<p>Its runs are private: only models trusted with private data see them.</p>
						{#if !privateData.available && !form.private && !readonly}
							<p class="mt-1 flex items-center gap-1.5">
								<LockIcon class="size-3.5 shrink-0" aria-hidden="true" />
								<span>
									Needs a provider trusted with private data.
									<a
										class="underline underline-offset-4 hover:text-foreground"
										href={resolve('settings/providers')}>Settings → Providers</a
									>
								</span>
							</p>
						{/if}
					{/snippet}
					<Switch
						id="agent-private"
						checked={form.private}
						disabled={privateLocked}
						onCheckedChange={(v) => (form.private = v)}
					/>
				</SettingsRow>
				{#if untrustedModel}
					<p
						class="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-700 dark:text-amber-400"
					>
						<TriangleAlertIcon class="mt-0.5 size-4 shrink-0" />
						This model isn't trusted with private data. Pick a trusted model, or turn off Private agent.
					</p>
				{/if}
			{/if}
			{#if agent?.skillNames.length}
				<SettingsRow label="Skills" description="Skills this agent works with." stack>
					<ul class="flex flex-wrap gap-1.5 sm:justify-end" aria-label="Skills">
						{#each agent.skillNames as skill (skill)}
							<li
								class="inline-flex items-center gap-1 rounded-md bg-violet-500/10 px-1.5 text-xs leading-5 font-medium text-violet-700 dark:bg-violet-400/15 dark:text-violet-300"
							>
								<SparklesIcon class="size-3" aria-hidden="true" />{skill}
							</li>
						{/each}
					</ul>
				</SettingsRow>
			{/if}
			<SettingsRow
				label="Restrict tools"
				for="restrict-tools"
				description={form.restrictTools
					? `${tools ? `${allowedToolCount} of ${tools.length}` : form.allowlist.length} allowed. Tools added later stay off until you tick them.`
					: 'The agent can use every tool, including ones from servers you add later.'}
			>
				<Switch
					id="restrict-tools"
					checked={form.restrictTools}
					disabled={readonly}
					onCheckedChange={(v) => (form.restrictTools = v)}
				/>
			</SettingsRow>
			{#if form.restrictTools}
				{#if tools}
					<ToolAllowlist {tools} bind:value={form.allowlist} disabled={readonly} />
				{:else}
					<p class="py-4 text-center text-sm text-muted-foreground" role="status">Loading tools…</p>
				{/if}
			{/if}
		</SettingsSection>
	{/if}

	<SettingsSection
		title="Behaviour"
		description={coding
			? 'When a run alerts you.'
			: 'How a run talks to you, and how long it may go.'}
	>
		{#snippet icon()}{@render glyph(Settings2Icon)}{/snippet}
		{#if showCanAsk}
			<SettingsRow
				label="Can ask you questions"
				description="{CAN_ASK_OPTIONS[form.canAsk].description}{form.canAsk === 'never'
					? ''
					: ' Runs appear as chats you can reply to.'}"
				stack
			>
				<Select.Root type="single" bind:value={form.canAsk} disabled={readonly}>
					<Select.Trigger
						class="w-full sm:w-56 {readonly ? readonlySelect : ''}"
						aria-label="Can ask you questions"
					>
						{CAN_ASK_OPTIONS[form.canAsk].label}
					</Select.Trigger>
					<Select.Content>
						{#each AGENT_CAN_ASK_VALUES as option (option)}
							<Select.Item value={option}>{CAN_ASK_OPTIONS[option].label}</Select.Item>
						{/each}
					</Select.Content>
				</Select.Root>
			</SettingsRow>
		{/if}
		{#if showAlerts}
			<SettingsRow
				label="Alert me"
				description="{ALERT_OPTIONS[form.alertMode]
					.description} This never mutes failed runs or questions."
				stack
			>
				<Select.Root type="single" bind:value={form.alertMode} disabled={readonly}>
					<Select.Trigger
						class="w-full sm:w-56 {readonly ? readonlySelect : ''}"
						aria-label="Alert me"
					>
						{ALERT_OPTIONS[form.alertMode].label}
					</Select.Trigger>
					<Select.Content>
						{#each AGENT_ALERT_MODES as option (option)}
							<Select.Item value={option}>{ALERT_OPTIONS[option].label}</Select.Item>
						{/each}
					</Select.Content>
				</Select.Root>
			</SettingsRow>
		{/if}
		{#if !coding}
			<SettingsRow
				label="Max steps"
				for="agent-max-steps"
				description="Tool calls per run before the agent stops."
				stack
			>
				{#if readonly}
					<!-- Read-only: the effective value, not a placeholder that looks empty. -->
					<Input
						id="agent-max-steps"
						readonly
						class="w-full sm:w-36 {readonlyField}"
						value={form.maxSteps === '' ? '25' : String(form.maxSteps)}
					/>
				{:else}
					<Input
						id="agent-max-steps"
						type="number"
						min={1}
						max={100}
						bind:value={form.maxSteps}
						placeholder="Default (25)"
						class="w-full sm:w-36"
					/>
				{/if}
			</SettingsRow>
		{/if}
	</SettingsSection>

	{#if !readonly}
		<FormFooter
			saveLabel={agent ? 'Save changes' : 'Create agent'}
			busyLabel={agent ? 'Saving…' : 'Creating…'}
			{canSave}
			{busy}
			{missing}
			dirty={!!agent && dirty}
			onsave={save}
			ondiscard={agent ? discardChanges : undefined}
			cancel={agent ? undefined : resolve('agents')}
		/>
	{/if}
</div>
