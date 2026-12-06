<script lang="ts">
	import { resolve } from '$app/paths';
	import BotIcon from '@lucide/svelte/icons/bot';
	import CodeXmlIcon from '@lucide/svelte/icons/code-xml';
	import MessageCircleIcon from '@lucide/svelte/icons/message-circle';
	import CalendarClockIcon from '@lucide/svelte/icons/calendar-clock';
	import ZapIcon from '@lucide/svelte/icons/zap';
	import HandIcon from '@lucide/svelte/icons/hand';
	import WebhookIcon from '@lucide/svelte/icons/webhook';
	import CpuIcon from '@lucide/svelte/icons/cpu';
	import WrenchIcon from '@lucide/svelte/icons/wrench';
	import PlayIcon from '@lucide/svelte/icons/play';
	import LoaderCircleIcon from '@lucide/svelte/icons/loader-circle';
	import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
	import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
	import InfoIcon from '@lucide/svelte/icons/info';
	import SparklesIcon from '@lucide/svelte/icons/sparkles';
	import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
	import { Button } from '$lib/components/ui/button/index.js';
	import { describeCron, parseCron } from '$lib/cron.js';
	import { agentDisplayName, EVENT_LABELS, ordinal, TRIGGER_LABELS } from '$lib/agent-labels.js';
	import type { AgentEventName, AgentTriggerType } from '$lib/types.js';
	import WidgetCard from './widget-card.svelte';
	import { cn } from '$lib/utils.js';

	/**
	 * An ```agent fence: the agent create_agent / get_agent / update_agent
	 * returned, as a card with its schedule, model and tools, plus Open and
	 * Run buttons so an agent made in chat ends with something to act on.
	 */
	type AgentCard = {
		id: string;
		name: string;
		description: string | null;
		triggerType: AgentTriggerType;
		cron: string | null;
		event: AgentEventName | null;
		every: number;
		model: string | null;
		tools: string[] | null;
		skills: string[];
		coding: string | null;
		enabled: boolean;
		nextRunAt: number | null;
	};

	type Props = {
		code: string;
		isIncomplete: boolean;
	};

	let { code, isIncomplete }: Props = $props();

	const rec = (v: unknown): Record<string, unknown> | null =>
		typeof v === 'object' && v !== null && !Array.isArray(v)
			? (v as Record<string, unknown>)
			: null;
	const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
	const num = (v: unknown): number | null =>
		typeof v === 'number' && Number.isFinite(v) ? v : null;
	const strings = (v: unknown): string[] =>
		Array.isArray(v) ? v.map(str).filter((s): s is string => s !== null) : [];

	const agent = $derived.by((): AgentCard | null => {
		if (isIncomplete) return null;
		try {
			const root = rec(JSON.parse(code));
			const a = rec(root?.agent) ?? root;
			const id = str(a?.id);
			const name = str(a?.name);
			if (!a || !id || !name) return null;
			const trigger = rec(a.triggerConfig);
			const triggerType = (
				typeof a.triggerType === 'string' && a.triggerType in TRIGGER_LABELS
					? a.triggerType
					: 'manual'
			) as AgentTriggerType;
			const event = str(trigger?.event);
			const coding = rec(a.codingTarget);
			return {
				id,
				name,
				description: str(a.description),
				triggerType,
				cron: str(trigger?.cron),
				event: event && event in EVENT_LABELS ? (event as AgentEventName) : null,
				every: num(trigger?.every) ?? 1,
				model: str(a.modelName) ?? str(coding?.model) ?? str(a.modelId),
				tools:
					a.toolAllowlist === null || a.toolAllowlist === undefined
						? null
						: strings(a.toolAllowlist),
				skills: strings(a.skillNames),
				coding: coding ? (str(coding.projectTitle) ?? 'a project') : null,
				enabled: a.enabled !== false,
				nextRunAt: num(a.nextRunAt)
			};
		} catch {
			return null;
		}
	});

	const timeFmt = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
	const dayFmt = new Intl.DateTimeFormat(undefined, { weekday: 'long' });

	function clock(time: string): string {
		const [h, m] = time.split(':').map(Number);
		return timeFmt.format(new Date(2000, 0, 1, h, m));
	}

	/** "0 9 * * 1-5" → "Runs every weekday at 9:00 AM". */
	function scheduleLabel(cron: string | null): string {
		if (!cron) return 'Runs on a schedule';
		const spec = parseCron(cron);
		const described = () => {
			const text = describeCron(cron, 'auto');
			return text ? `Runs ${text.charAt(0).toLowerCase()}${text.slice(1)}` : cron;
		};
		if (!spec) return described();
		switch (spec.kind) {
			case 'minutes':
				return spec.every === 1 ? 'Runs every minute' : `Runs every ${spec.every} minutes`;
			case 'hourly':
				if (spec.every > 1) return `Runs every ${spec.every} hours`;
				return spec.minute
					? `Runs hourly at :${String(spec.minute).padStart(2, '0')}`
					: 'Runs every hour';
			case 'daily':
				return `Runs every day at ${clock(spec.time)}`;
			case 'monthly':
				return `Runs monthly on the ${ordinal(spec.day)} at ${clock(spec.time)}`;
			case 'weekly': {
				const days = [...spec.days].sort((a, b) => a - b).join(',');
				const at = clock(spec.time);
				if (days === '1,2,3,4,5') return `Runs every weekday at ${at}`;
				if (days === '0,6') return `Runs weekends at ${at}`;
				if (spec.days.length === 1) {
					// 2024-01-07 is a Sunday, so day n of that week is weekday n.
					return `Runs every ${dayFmt.format(new Date(2024, 0, 7 + spec.days[0]))} at ${at}`;
				}
				return described();
			}
		}
	}

	const weekdayFmt = new Intl.DateTimeFormat(undefined, { weekday: 'long' });
	const dateFmt = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
	const dayStart = (ms: number) => {
		const d = new Date(ms);
		return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
	};
	/**
	 * "in 25 min" / "in 2h" within the day, then "tomorrow at 9:00 AM", "Friday at …",
	 * or "Mar 3 at …" further out. The time is left off when the schedule label already names it.
	 */
	function nextRun(ms: number, withTime: boolean): string {
		const diff = ms - Date.now();
		if (diff < 60_000) return 'any moment';
		if (diff < 3600_000) return `in ${Math.round(diff / 60_000)} min`;
		const days = Math.round((dayStart(ms) - dayStart(Date.now())) / (24 * 3600_000));
		if (days === 0) return `in ${Math.round(diff / 3600_000)}h`;
		const day =
			days === 1 ? 'tomorrow' : days > 0 && days < 6 ? weekdayFmt.format(ms) : dateFmt.format(ms);
		return withTime ? `${day} at ${timeFmt.format(ms)}` : day;
	}

	/** Whether the schedule label already says the time ("Runs every day at 9:00 AM"). */
	function namesTime(a: AgentCard): boolean {
		if (a.triggerType !== 'schedule' || !a.cron) return false;
		const kind = parseCron(a.cron)?.kind;
		return kind === 'daily' || kind === 'weekly' || kind === 'monthly';
	}

	type Trigger = { icon: typeof BotIcon; label: string };
	function trigger(a: AgentCard): Trigger {
		switch (a.triggerType) {
			case 'schedule':
				return { icon: CalendarClockIcon, label: scheduleLabel(a.cron) };
			case 'event': {
				const what = a.event ? EVENT_LABELS[a.event].toLowerCase() : 'an event';
				return {
					icon: ZapIcon,
					label: a.every > 1 ? `Runs on every ${ordinal(a.every)} ${what}` : `Runs on ${what}`
				};
			}
			case 'persona':
				return { icon: MessageCircleIcon, label: 'Chat persona' };
			case 'http':
				return { icon: WebhookIcon, label: 'Runs when called via the HTTP API' };
			default:
				return { icon: HandIcon, label: 'Runs when you start it' };
		}
	}

	const ACRONYMS = new Set(['url', 'api', 'http', 'pr', 'id', 'mcp', 'sql', 'pdf', 'csv']);

	/** "search_chats" / "github__fetch_url" → "Search chats" / "Fetch URL". */
	function toolLabel(name: string): string {
		const words = (name.split('__').pop() ?? name)
			.split(/[_\s-]+/)
			.filter(Boolean)
			.map((w) => (ACRONYMS.has(w.toLowerCase()) ? w.toUpperCase() : w.toLowerCase()));
		const label = words.join(' ');
		return label.charAt(0).toUpperCase() + label.slice(1);
	}

	/**
	 * A stable hue per agent (hashed from its id), so agents are told apart at a
	 * glance. Full class strings so Tailwind keeps them.
	 */
	const HUES = [
		'bg-sky-100 text-sky-700 ring-sky-300/70 dark:bg-sky-400/20 dark:text-sky-300 dark:ring-sky-400/30',
		'bg-violet-100 text-violet-700 ring-violet-300/70 dark:bg-violet-400/20 dark:text-violet-300 dark:ring-violet-400/30',
		'bg-emerald-100 text-emerald-700 ring-emerald-300/70 dark:bg-emerald-400/20 dark:text-emerald-300 dark:ring-emerald-400/30',
		'bg-amber-100 text-amber-700 ring-amber-300/70 dark:bg-amber-400/20 dark:text-amber-300 dark:ring-amber-400/30',
		'bg-rose-100 text-rose-700 ring-rose-300/70 dark:bg-rose-400/20 dark:text-rose-300 dark:ring-rose-400/30',
		'bg-teal-100 text-teal-700 ring-teal-300/70 dark:bg-teal-400/20 dark:text-teal-300 dark:ring-teal-400/30',
		'bg-indigo-100 text-indigo-700 ring-indigo-300/70 dark:bg-indigo-400/20 dark:text-indigo-300 dark:ring-indigo-400/30',
		'bg-orange-100 text-orange-700 ring-orange-300/70 dark:bg-orange-400/20 dark:text-orange-300 dark:ring-orange-400/30'
	];
	function hue(id: string): string {
		let h = 0;
		for (const ch of id) h = (Math.imul(h, 31) + ch.charCodeAt(0)) | 0;
		return HUES[Math.abs(h) % HUES.length];
	}

	// Run now: the same endpoint the Agents page uses.
	type RunState =
		| { kind: 'idle' }
		| { kind: 'pending' }
		| { kind: 'started'; runId: string | null }
		| { kind: 'ignored'; message: string }
		| { kind: 'error'; message: string };
	let run = $state<RunState>({ kind: 'idle' });
	// Briefly hold the button after a start so a double click doesn't queue two runs.
	let cooling = $state(false);

	/** Server messages arrive without a full stop; add one before the follow-up link. */
	const sentence = (msg: string) => (/[.!?]$/.test(msg) ? msg : `${msg}.`);

	async function runNow(id: string) {
		if (run.kind === 'pending' || cooling) return;
		run = { kind: 'pending' };
		try {
			const res = await fetch(`/api/agents/${encodeURIComponent(id)}/run`, { method: 'POST' });
			const body = (await res.json().catch(() => null)) as {
				ignored?: boolean;
				message?: string;
				run?: { id?: string };
			} | null;
			if (!res.ok) throw new Error(body?.message ?? `Request failed (${res.status})`);
			run = body?.ignored
				? { kind: 'ignored', message: body.message ?? 'Run ignored' }
				: { kind: 'started', runId: body?.run?.id ?? null };
			if (run.kind === 'started') {
				cooling = true;
				setTimeout(() => (cooling = false), 3000);
			}
		} catch (e) {
			run = { kind: 'error', message: e instanceof Error ? e.message : 'Failed to start run' };
		}
	}
</script>

<WidgetCard
	icon={BotIcon}
	status={agent ? 'ready' : isIncomplete ? 'loading' : 'error'}
	loadingLabel="Setting up agent…"
	errorLabel="Could not show this agent"
	skeletonClass="h-[11rem]"
	raw={code}
	class="@container"
>
	{#if agent}
		{@const t = trigger(agent)}
		{@const TriggerIcon = t.icon}
		{@const AvatarIcon = agent.coding
			? CodeXmlIcon
			: agent.triggerType === 'persona'
				? MessageCircleIcon
				: BotIcon}
		{@const agentHref = resolve(`/agents/${agent.id}`)}
		{@const displayName = agentDisplayName(agent.name)}
		{@const showStatus =
			!agent.enabled || agent.triggerType === 'schedule' || agent.triggerType === 'event'}
		{@const toolNames = agent.tools?.map(toolLabel).join(', ') ?? ''}
		{@const when = !agent.enabled
			? agent.triggerType === 'persona'
				? null
				: 'Won’t run until resumed'
			: agent.nextRunAt
				? `Next run ${nextRun(agent.nextRunAt, !namesTime(agent))}`
				: null}

		<!-- On wide cards the actions sit beside the details instead of in a row of their own. -->
		<div class="flex min-w-0 flex-col @xl:flex-row @xl:items-end">
			<!-- Identity: a tinted avatar in the agent's own hue, name and status. -->
			<div
				class={cn(
					'flex min-w-0 gap-3 px-4 pt-4 @xl:flex-1 @xl:pb-4',
					agent.description ? 'items-start' : 'items-center'
				)}
			>
				<div
					class={cn(
						'flex size-11 shrink-0 items-center justify-center rounded-xl ring-1 ring-inset',
						hue(agent.id),
						!agent.enabled && 'opacity-70 grayscale'
					)}
					aria-hidden="true"
				>
					<AvatarIcon class="size-5" />
				</div>
				<div class="flex min-w-0 flex-1 flex-col gap-0.5">
					<div class="flex min-h-6 min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
						<h3
							class={cn(
								'min-w-0 truncate text-base leading-6 font-semibold',
								!agent.enabled && 'text-foreground/80'
							)}
							title={agent.name}
						>
							{displayName}
						</h3>
						{#if showStatus}
							<span
								class={cn(
									'inline-flex shrink-0 items-center gap-1.5 rounded-full px-2 text-xs leading-5 font-medium',
									agent.enabled
										? 'bg-emerald-500/10 text-emerald-800 dark:text-emerald-300'
										: 'bg-muted text-muted-foreground ring-1 ring-border ring-inset'
								)}
							>
								<span
									class={cn(
										'size-1.5 rounded-full',
										agent.enabled ? 'bg-emerald-500' : 'bg-muted-foreground/60'
									)}
									aria-hidden="true"
								></span>
								{agent.enabled ? 'Active' : 'Paused'}
							</span>
						{/if}
					</div>
					{#if agent.description}
						<p
							class="line-clamp-3 text-sm text-pretty text-muted-foreground @md:line-clamp-2"
							title={agent.description}
						>
							{agent.description}
						</p>
					{/if}
					<!-- Hero: when it runs, in one plain sentence, with the next run right after it. -->
					<p class="mt-2 flex min-w-0 items-start gap-2 text-sm leading-5">
						<TriggerIcon
							class="mt-0.5 size-4 shrink-0 {agent.enabled
								? 'text-foreground/70'
								: 'text-muted-foreground'}"
							aria-hidden="true"
						/>
						<span class="min-w-0">
							<span class={cn('font-medium', !agent.enabled && 'text-foreground/85')}
								>{t.label}</span
							>
							{#if when}
								<span class="hidden text-muted-foreground @md:inline" aria-hidden="true"
									>&nbsp;·&nbsp;</span
								><span
									class={cn(
										'block tabular-nums @md:inline @md:whitespace-nowrap',
										agent.enabled
											? 'text-muted-foreground'
											: 'text-amber-800/90 dark:text-amber-300/80'
									)}>{when}</span
								>
							{/if}
						</span>
					</p>
					<!-- Quiet meta: tools, skills, then the model (the long, truncatable item wraps last). -->
					<ul
						class="flex min-w-0 flex-wrap items-center gap-x-3.5 gap-y-1.5 pt-2 text-xs text-muted-foreground"
					>
						<li class="flex min-w-0 items-center gap-1.5">
							{#if agent.coding}
								<CodeXmlIcon class="size-3.5 shrink-0" aria-hidden="true" />
								<span class="truncate font-medium text-foreground/85"
									>Coding task in {agent.coding}</span
								>
							{:else}
								<WrenchIcon class="size-3.5 shrink-0" aria-hidden="true" />
								{#if agent.tools === null}
									<span class="font-medium text-foreground/85">All tools</span>
								{:else if agent.tools.length === 0}
									<span>No tools</span>
								{:else}
									<span class="font-medium text-foreground/85" title={toolNames}
										>{agent.tools.length === 1 ? '1 tool' : `${agent.tools.length} tools`}<span
											class="sr-only">: {toolNames}</span
										></span
									>
								{/if}
							{/if}
						</li>
						{#if agent.skills.length && !agent.coding}
							<li>
								<span
									class="inline-flex items-center gap-1 rounded-md bg-violet-500/10 px-1.5 leading-5 font-medium text-violet-700 dark:bg-violet-400/15 dark:text-violet-300"
									title={agent.skills.join(', ')}
								>
									<SparklesIcon class="size-3" aria-hidden="true" />
									{agent.skills.length === 1 ? '1 skill' : `${agent.skills.length} skills`}<span
										class="sr-only">: {agent.skills.join(', ')}</span
									>
								</span>
							</li>
						{/if}
						<li class="flex min-w-0 items-center gap-1.5" title={agent.model ?? undefined}>
							<CpuIcon class="size-3.5 shrink-0" aria-hidden="true" />
							<span class="sr-only">Model:</span>
							<span class={cn('truncate', agent.model && 'font-medium text-foreground/85')}
								>{agent.model ?? 'Default model'}</span
							>
						</li>
					</ul>
				</div>
			</div>

			<!-- Actions -->
			<div
				class="flex flex-wrap items-center gap-x-2 gap-y-2.5 px-4 pt-3.5 pb-4 @xl:max-w-80 @xl:shrink-0 @xl:justify-end @xl:self-center @xl:pb-0 @xl:pl-0"
			>
				<Button
					size="sm"
					variant={agent.enabled ? 'default' : 'secondary'}
					onclick={() => runNow(agent.id)}
					aria-disabled={run.kind === 'pending' || cooling || undefined}
					aria-busy={run.kind === 'pending' || undefined}
					title={!agent.enabled ? 'Runs once, even while paused' : undefined}
					class={cn(
						'min-w-[7.5rem] flex-1 justify-center aria-busy:opacity-80 aria-disabled:cursor-default @md:flex-none',
						!agent.enabled && 'ring-1 ring-border ring-inset'
					)}
					aria-label={`${agent.enabled ? 'Run now' : 'Run once'}: ${displayName}`}
				>
					{#if run.kind === 'pending'}
						<LoaderCircleIcon class="size-4 animate-spin motion-reduce:animate-none" />
						Starting…
					{:else}
						<PlayIcon class="size-4" />
						{agent.enabled ? 'Run now' : 'Run once'}
					{/if}
				</Button>
				<Button
					size="sm"
					variant="outline"
					href={agentHref}
					class="min-w-24 flex-1 border-foreground/15 @md:flex-none dark:border-foreground/20"
					aria-label={`Open ${displayName}`}
				>
					Open
					<ChevronRightIcon class="size-4" />
				</Button>
				<span class="sr-only" aria-live="polite"
					>{run.kind === 'started'
						? 'Run started'
						: run.kind === 'ignored'
							? run.message
							: run.kind === 'pending'
								? 'Starting run'
								: ''}</span
				>
				{#if run.kind !== 'idle' && run.kind !== 'pending'}
					<div
						class="min-w-0 basis-full text-xs @md:flex-1 @md:basis-0 @xl:flex-none @xl:basis-full @xl:text-right"
					>
						{#if run.kind === 'started'}
							<span class="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-300">
								<CircleCheckIcon class="size-3.5 shrink-0" aria-hidden="true" />
								Run started
								{#if run.runId}
									<span aria-hidden="true">·</span>
									<a
										href={resolve(`/agents/${agent.id}/runs/${run.runId}`)}
										class="font-medium underline underline-offset-2 hover:text-foreground"
										>View run</a
									>
								{/if}
							</span>
						{:else if run.kind === 'ignored'}
							<span class="inline-flex items-center gap-1.5 text-muted-foreground">
								<InfoIcon class="size-3.5 shrink-0" aria-hidden="true" />
								{sentence(run.message)}
							</span>
						{:else if run.kind === 'error'}
							<span class="inline-flex items-start gap-1.5 text-destructive" role="alert">
								<CircleAlertIcon class="mt-px size-3.5 shrink-0" aria-hidden="true" />
								<span
									>{sentence(run.message)}
									<a
										href={agentHref}
										class="font-medium whitespace-nowrap underline underline-offset-2 hover:text-foreground"
										>Check agent settings</a
									></span
								>
							</span>
						{/if}
					</div>
				{/if}
			</div>
		</div>
	{/if}
</WidgetCard>
