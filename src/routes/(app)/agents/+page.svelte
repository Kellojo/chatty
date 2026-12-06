<script lang="ts">
	import { goto, invalidateAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import BotIcon from '@lucide/svelte/icons/bot';
	import CalendarClockIcon from '@lucide/svelte/icons/calendar-clock';
	import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
	import CircleXIcon from '@lucide/svelte/icons/circle-x';
	import MousePointerClickIcon from '@lucide/svelte/icons/mouse-pointer-click';
	import WebhookIcon from '@lucide/svelte/icons/webhook';
	import ZapIcon from '@lucide/svelte/icons/zap';
	import CodeXmlIcon from '@lucide/svelte/icons/code-xml';
	import SparklesIcon from '@lucide/svelte/icons/sparkles';
	import WrenchIcon from '@lucide/svelte/icons/wrench';
	import HandIcon from '@lucide/svelte/icons/hand';
	import HistoryIcon from '@lucide/svelte/icons/history';
	import LoaderCircleIcon from '@lucide/svelte/icons/loader-circle';
	import MessageCircleIcon from '@lucide/svelte/icons/message-circle';
	import PencilIcon from '@lucide/svelte/icons/pencil';
	import PlayIcon from '@lucide/svelte/icons/play';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import Trash2Icon from '@lucide/svelte/icons/trash-2';
	import EyeIcon from '@lucide/svelte/icons/eye';
	import LockIcon from '@lucide/svelte/icons/lock';
	import { toast } from 'svelte-sonner';
	import { SvelteSet } from 'svelte/reactivity';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Badge } from '$lib/components/ui/badge/index.js';
	import * as Dialog from '$lib/components/ui/dialog/index.js';
	import { Switch } from '$lib/components/ui/switch/index.js';
	import EmptyState from '$lib/components/app/EmptyState.svelte';
	import PageHeader from '$lib/components/app/PageHeader.svelte';
	import RowMenu, { type RowMenuItem } from '$lib/components/app/settings/RowMenu.svelte';
	import { agentDisplayName, formatRunError, isStoppedRun } from '$lib/agent-labels.js';
	import {
		agentHue,
		nextRunPhrase,
		RUN_KINDS,
		runKind,
		scheduleNamesTime,
		triggerSentence,
		type RunKind,
		type TriggerFacts
	} from '$lib/agent-display.js';
	import { formatDateTime, formatTimeAgo } from '$lib/datetime.js';
	import { cn } from '$lib/utils.js';
	import { onServerEvent } from '$lib/state/events.svelte.js';
	import type { Agent, AgentRun, AgentTriggerType } from '$lib/types.js';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	const TRIGGER_ICONS: Record<AgentTriggerType, typeof BotIcon> = {
		schedule: CalendarClockIcon,
		event: ZapIcon,
		persona: MessageCircleIcon,
		http: WebhookIcon,
		manual: HandIcon
	};

	const triggerFacts = (agent: Agent): TriggerFacts => ({
		triggerType: agent.triggerType,
		cron: agent.triggerConfig.cron,
		event: agent.triggerConfig.event,
		every: agent.triggerConfig.every
	});

	// Agents with a run request or an enable toggle in flight; only those rows wait on it.
	const runBusy = new SvelteSet<string>();
	const toggleBusy = new SvelteSet<string>();
	let deleteTarget = $state<Agent | null>(null);
	let deleteBusy = $state(false);

	$effect(() => {
		let timer: ReturnType<typeof setTimeout> | null = null;
		const schedule = () => {
			if (timer) return;
			timer = setTimeout(() => {
				timer = null;
				void invalidateAll();
			}, 300);
		};
		const off = onServerEvent((event) => {
			if (event.type === 'agent.run.started' || event.type === 'agent.run.finished') schedule();
		});
		return () => {
			off();
			if (timer) clearTimeout(timer);
		};
	});

	/** Rows that want something from you first, switched-off ones last; otherwise the server's order. */
	function rank(agent: Agent): number {
		const last = data.recentRuns[agent.id]?.[0];
		if (last?.status === 'awaiting_input') return 0;
		if (last?.status === 'failed' && !isStoppedRun(last)) return 1;
		return agent.enabled ? 2 : 3;
	}

	const sorted = $derived(data.agents.toSorted((a, b) => rank(a) - rank(b)));

	const sections = $derived([
		{
			title: 'Your agents',
			description: undefined,
			agents: sorted.filter((agent) => agent.userId !== null)
		},
		{
			title: 'Built-in',
			description:
				'Included with Chatty. You can switch them on or off and run them, but not edit them.',
			agents: sorted.filter((agent) => agent.userId === null)
		}
	]);

	function menuItems(agent: Agent, running: boolean): RowMenuItem[] {
		const builtin = agent.userId === null;
		const items: RowMenuItem[] = [];
		// A persona only does something inside a chat; there is nothing to run on its own.
		if (agent.triggerType !== 'persona') {
			items.push({
				label: running ? 'Running…' : 'Run now',
				icon: PlayIcon,
				disabled: runBusy.has(agent.id) || running,
				onSelect: () => runNow(agent)
			});
		}
		items.push(
			{
				label: 'Run history',
				icon: HistoryIcon,
				onSelect: () => goto(resolve(`/agents/${agent.id}/runs`))
			},
			{
				label: builtin ? 'View setup' : 'Edit',
				icon: builtin ? EyeIcon : PencilIcon,
				onSelect: () => goto(resolve(`/agents/${agent.id}`))
			}
		);
		if (!builtin) {
			items.push('separator', {
				label: 'Delete',
				icon: Trash2Icon,
				destructive: true,
				onSelect: () => (deleteTarget = agent)
			});
		}
		return items;
	}

	async function runNow(agent: Agent) {
		if (runBusy.has(agent.id)) return;
		runBusy.add(agent.id);
		try {
			const res = await fetch(`/api/agents/${agent.id}/run`, { method: 'POST' });
			const body = (await res.json().catch(() => null)) as {
				ignored?: boolean;
				message?: string;
			} | null;
			if (!res.ok) throw new Error(body?.message ?? `Request failed (${res.status})`);
			if (body?.ignored) toast(body.message ?? 'Run ignored');
			else toast.success('Run started');
			await invalidateAll();
		} catch (e) {
			toast.error(e instanceof Error ? e.message : 'Failed to start run');
		} finally {
			runBusy.delete(agent.id);
		}
	}

	async function toggleAgent(agent: Agent, checked: boolean) {
		if (toggleBusy.has(agent.id)) return;
		toggleBusy.add(agent.id);
		try {
			const res = await fetch(`/api/agents/${agent.id}`, {
				method: 'PATCH',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ enabled: checked })
			});
			if (!res.ok) {
				const body = (await res.json().catch(() => null)) as { message?: string } | null;
				throw new Error(body?.message ?? `Request failed (${res.status})`);
			}
			await invalidateAll();
		} catch (e) {
			toast.error(e instanceof Error ? e.message : 'Failed to update agent');
		} finally {
			toggleBusy.delete(agent.id);
		}
	}

	async function confirmDelete() {
		if (!deleteTarget || deleteBusy) return;
		deleteBusy = true;
		try {
			const res = await fetch(`/api/agents/${deleteTarget.id}`, { method: 'DELETE' });
			if (!res.ok) {
				const body = (await res.json().catch(() => null)) as { message?: string } | null;
				throw new Error(body?.message ?? `Request failed (${res.status})`);
			}
			toast.success('Agent deleted');
			deleteTarget = null;
			await invalidateAll();
		} catch (e) {
			toast.error(e instanceof Error ? e.message : 'Failed to delete agent');
		} finally {
			deleteBusy = false;
		}
	}
</script>

<svelte:head><title>Agents · Chatty</title></svelte:head>

<div class="flex min-h-0 flex-1 [scrollbar-gutter:stable] flex-col overflow-y-auto">
	<div class="mx-auto flex w-full max-w-6xl center-in-viewport flex-col gap-8 p-4 md:p-6">
		<PageHeader
			title="Agents"
			icon={BotIcon}
			description="Assistants that run on a schedule, on events or on demand, and personas you can chat with."
		>
			{#snippet actions()}
				<!-- The empty state carries these actions until there is something listed. -->
				{#if data.agents.some((agent) => agent.userId !== null)}
					<Button href={resolve('/agents/new')}><PlusIcon class="size-4" />New agent</Button>
				{/if}
			{/snippet}
		</PageHeader>

		{#each sections as section (section.title)}
			{#if section.agents.length > 0 || section.title === 'Your agents'}
				{@const headingId = `agents-${section.title.toLowerCase().replace(/\W+/g, '-')}`}
				<section class="flex flex-col gap-3" aria-labelledby={headingId}>
					<div class="flex flex-col gap-0.5 px-1">
						<h2 id={headingId} class="flex items-center gap-2 text-base font-semibold">
							{section.title}
							{#if section.agents.length > 0}
								<span class="text-sm font-normal text-muted-foreground tabular-nums"
									>{section.agents.length}</span
								>
							{/if}
						</h2>
						{#if section.description}
							<p class="text-sm text-muted-foreground">{section.description}</p>
						{/if}
					</div>
					{#if section.agents.length === 0}
						<div class="rounded-2xl border border-dashed border-border">
							<EmptyState
								compact
								icon={BotIcon}
								title="No agents yet"
								description="Create an agent to automate work on a schedule, react to events, or chat as a persona."
							>
								<Button size="sm" href={resolve('/agents/new')}>
									<PlusIcon class="size-4" />New agent
								</Button>
							</EmptyState>
						</div>
					{:else}
						<ul class="grid gap-3 md:grid-cols-2 xl:grid-cols-3" aria-label={section.title}>
							{#each section.agents as agent (agent.id)}
								{@render card(agent)}
							{/each}
						</ul>
					{/if}
				</section>
			{/if}
		{/each}
	</div>
</div>

{#snippet card(agent: Agent)}
	{@const running = data.runningAgentIds.includes(agent.id)}
	{@const last = data.recentRuns[agent.id]?.[0]}
	{@const display = agentDisplayName(agent.name)}
	{@const persona = agent.triggerType === 'persona'}
	{@const AvatarIcon = agent.codingTarget ? CodeXmlIcon : persona ? MessageCircleIcon : BotIcon}
	{@const TriggerIcon = TRIGGER_ICONS[agent.triggerType] ?? MousePointerClickIcon}
	{@const blurb = agent.description.replace(/\s*\(built-in\)(?=\.?$)/i, '')}
	{@const needsReply = !running && last?.status === 'awaiting_input' && !!last.conversationId}
	{@const failed = !running && last?.status === 'failed' && !isStoppedRun(last)}
	{@const failure = failed && last ? formatRunError(last.error) : null}
	{@const when = !agent.enabled
		? persona
			? null
			: 'Won’t run until switched on'
		: agent.nextRunAt
			? `Next ${nextRunPhrase(agent.nextRunAt, data.timeFormat, !scheduleNamesTime(triggerFacts(agent)))}`
			: null}
	<!-- The name's stretched link makes the whole card open the agent; controls sit above it (z-10). -->
	<li
		class={cn(
			'group relative flex min-w-0 flex-col rounded-2xl border bg-card text-card-foreground shadow-xs transition-[border-color,box-shadow]',
			'hover:border-foreground/20 hover:shadow-sm has-[[data-card-link]:focus-visible]:ring-2 has-[[data-card-link]:focus-visible]:ring-ring',
			needsReply ? 'border-warning/50' : failed ? 'border-destructive/30' : 'border-border/70'
		)}
	>
		<div class="flex min-w-0 flex-1 flex-col gap-3 p-4">
			<!-- Identity: the agent's own colour, name and state. -->
			<div class="flex min-w-0 items-start gap-3">
				<div
					class={cn(
						'flex size-11 shrink-0 items-center justify-center rounded-xl ring-1 ring-inset',
						agentHue(agent.id),
						!agent.enabled && 'opacity-60 grayscale'
					)}
					aria-hidden="true"
				>
					<AvatarIcon class="size-5" />
				</div>
				<div class="flex min-w-0 flex-1 flex-col gap-1 pt-0.5">
					<a
						href={resolve(`/agents/${agent.id}`)}
						data-card-link
						title={agent.name}
						class={cn(
							'truncate rounded-sm text-base leading-6 font-semibold outline-none after:absolute after:inset-0 after:rounded-2xl after:content-[""]',
							!agent.enabled && 'text-foreground/75'
						)}>{display}</a
					>
					<div class="flex min-w-0 flex-wrap items-center gap-1.5">
						{@render status(agent, running, last)}
						{#if data.privateData.enabled && agent.private}
							<span
								class="inline-flex items-center gap-1 rounded-full bg-muted px-2 text-xs leading-5 text-muted-foreground ring-1 ring-border ring-inset"
								title="Private agent: its runs only use trusted models"
							>
								<LockIcon class="size-3" aria-hidden="true" />Private
							</span>
						{/if}
					</div>
				</div>
				<div class="relative z-10 -mt-1 -mr-2">
					<RowMenu label="Actions for {display}" items={menuItems(agent, running)} />
				</div>
			</div>

			{#if blurb}
				<p class="line-clamp-2 text-sm text-pretty text-muted-foreground" title={blurb}>{blurb}</p>
			{/if}

			{#if failure}
				<p
					class="line-clamp-2 rounded-lg bg-destructive/[0.06] px-2.5 py-1.5 text-xs text-destructive dark:bg-destructive/10"
					title={failure}
				>
					<span class="font-medium">Last run failed:</span>
					{failure}
				</p>
			{/if}

			<!-- Hero: when it runs, in one plain sentence, with the next run right after it. -->
			<div class="mt-auto flex min-w-0 flex-col gap-2 pt-1">
				<p class="flex min-w-0 items-start gap-2 text-sm leading-5">
					<TriggerIcon
						class={cn(
							'mt-0.5 size-4 shrink-0',
							agent.enabled ? 'text-foreground/70' : 'text-muted-foreground'
						)}
						aria-hidden="true"
					/>
					<span class="min-w-0">
						<span class={cn('font-medium', !agent.enabled && 'text-foreground/80')}
							>{triggerSentence(triggerFacts(agent), data.timeFormat)}</span
						>
						{#if when}
							<span
								class={cn(
									'block tabular-nums',
									agent.enabled ? 'text-muted-foreground' : 'text-foreground/60'
								)}
								title={agent.enabled && agent.nextRunAt
									? formatDateTime(agent.nextRunAt, data.timeFormat)
									: undefined}>{when}</span
							>
						{/if}
					</span>
				</p>
				<!-- Quiet facts: tools, skills, or the coding project. -->
				<ul
					class="flex min-w-0 flex-wrap items-center gap-x-3.5 gap-y-1 text-xs text-muted-foreground"
				>
					{#if agent.codingTarget}
						<li
							class="flex min-w-0 items-center gap-1.5"
							title="Runs as a coding task in {agent.codingTarget.projectTitle}"
						>
							<CodeXmlIcon class="size-3.5 shrink-0" aria-hidden="true" />
							<span class="truncate">Coding in {agent.codingTarget.projectTitle}</span>
						</li>
					{:else}
						<li class="flex items-center gap-1.5">
							<WrenchIcon class="size-3.5 shrink-0" aria-hidden="true" />
							{#if agent.toolAllowlist === null}
								All tools
							{:else if agent.toolAllowlist.length === 0}
								No tools
							{:else}
								<span title={agent.toolAllowlist.join(', ')}
									>{agent.toolAllowlist.length === 1
										? '1 tool'
										: `${agent.toolAllowlist.length} tools`}</span
								>
							{/if}
						</li>
						{#if agent.skillNames.length}
							<li>
								<span
									class="inline-flex items-center gap-1 rounded-md bg-violet-500/10 px-1.5 leading-5 font-medium text-violet-700 dark:bg-violet-400/15 dark:text-violet-300"
									title={agent.skillNames.join(', ')}
								>
									<SparklesIcon class="size-3" aria-hidden="true" />
									{agent.skillNames.length === 1 ? '1 skill' : `${agent.skillNames.length} skills`}
								</span>
							</li>
						{/if}
					{/if}
				</ul>
			</div>
		</div>

		<!-- Footer: last run on the left; run and on/off on the right. -->
		<div
			class="flex min-h-12 items-center gap-2 border-t border-border/60 py-2 pr-3 pl-4 text-xs text-muted-foreground"
		>
			<div class="flex min-w-0 flex-1 items-center gap-2.5">
				{#if data.recentRuns[agent.id]?.length}
					{@render runStrip(agent, data.recentRuns[agent.id])}
				{/if}
				<span class="min-w-0 truncate">
					{#if agent.lastRunAt}
						<span title={formatDateTime(agent.lastRunAt, data.timeFormat)}
							>{formatTimeAgo(agent.lastRunAt)}</span
						>
					{:else if !persona}
						Never run
					{/if}
				</span>
			</div>
			{#if !persona}
				<Button
					variant="ghost"
					size="sm"
					class="relative z-10 h-8 gap-1.5 px-2.5 text-foreground"
					aria-label={running ? `${display} is running` : `Run ${display} now`}
					disabled={runBusy.has(agent.id) || running}
					onclick={() => runNow(agent)}
				>
					{#if runBusy.has(agent.id) || running}
						<LoaderCircleIcon class="size-4 animate-spin motion-reduce:animate-none" />
					{:else}
						<PlayIcon class="size-4" />
					{/if}
					{running ? 'Running' : 'Run'}
				</Button>
			{/if}
			<Switch
				class="relative z-10"
				checked={agent.enabled}
				aria-label="Enable {display}"
				disabled={toggleBusy.has(agent.id)}
				onCheckedChange={(checked) => toggleAgent(agent, checked)}
			/>
		</div>
	</li>
{/snippet}

{#snippet runStrip(agent: Agent, runs: AgentRun[])}
	{@const counts = runs.reduce<Record<string, number>>((acc, run) => {
		const key = runKind(run);
		acc[key] = (acc[key] ?? 0) + 1;
		return acc;
	}, {})}
	{@const summary = Object.entries(counts)
		.map(([kind, n]) => `${n} ${RUN_KINDS[kind as RunKind].label.toLowerCase()}`)
		.join(', ')}
	<!-- Oldest on the left, newest on the right; the strip opens the run history. -->
	<a
		href={resolve(`/agents/${agent.id}/runs`)}
		class="relative z-10 -mx-1 flex shrink-0 items-center gap-[3px] rounded-md px-1 py-1.5 outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
		aria-label="Run history of {agentDisplayName(agent.name)}: last {runs.length} runs, {summary}"
	>
		{#each runs.toReversed() as run (run.id)}
			{@const kind = RUN_KINDS[runKind(run)]}
			<span
				class={cn('size-2.5 rounded-[3px]', kind.class)}
				title="{kind.label} · {formatDateTime(run.startedAt, data.timeFormat)}"
				aria-hidden="true"
			></span>
		{/each}
	</a>
{/snippet}

{#snippet status(agent: Agent, running: boolean, last: AgentRun | undefined)}
	{@const display = agentDisplayName(agent.name)}
	{#if running}
		{@const chat =
			last?.status === 'running' && last.conversationId
				? resolve(`/chat/${last.conversationId}`)
				: undefined}
		<Badge
			href={chat}
			aria-label={chat ? `Open the running chat of ${display}` : undefined}
			variant="outline"
			class="relative z-10 border-info/50 text-info-foreground [a&]:hover:bg-info/10"
		>
			<LoaderCircleIcon class="size-3 animate-spin motion-reduce:animate-none" />Running
		</Badge>
	{:else if last?.status === 'awaiting_input' && last.conversationId}
		<Badge
			href={resolve(`/chat/${last.conversationId}`)}
			aria-label="Reply to {display}"
			variant="outline"
			class="relative z-10 border-warning/50 text-warning-foreground [a&]:hover:bg-warning/10"
			title="The latest run asked a question; open its chat to reply"
		>
			<CircleAlertIcon class="size-3" />Needs your reply
		</Badge>
	{:else if last?.status === 'failed' && !isStoppedRun(last)}
		<Badge
			href={resolve(`/agents/${agent.id}/runs`)}
			aria-label="See the failed run of {display}"
			variant="outline"
			class="relative z-10 border-destructive/40 text-destructive [a&]:hover:bg-destructive/10"
			title="See this agent's runs"
		>
			<CircleXIcon class="size-3" />Failed
		</Badge>
	{:else if agent.triggerType === 'persona'}
		<span class="text-xs leading-5 text-muted-foreground">Persona</span>
	{:else}
		<span
			class={cn(
				'inline-flex items-center gap-1.5 rounded-full px-2 text-xs leading-5 font-medium',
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
			{agent.enabled ? 'Active' : 'Off'}
		</span>
	{/if}
{/snippet}

<Dialog.Root open={deleteTarget !== null} onOpenChange={(open) => !open && (deleteTarget = null)}>
	<Dialog.Content>
		<Dialog.Header>
			<Dialog.Title>Delete agent?</Dialog.Title>
			<Dialog.Description>
				"{deleteTarget ? agentDisplayName(deleteTarget.name) : ''}" and its run history will be
				permanently deleted.
			</Dialog.Description>
		</Dialog.Header>
		<Dialog.Footer>
			<Button variant="outline" onclick={() => (deleteTarget = null)}>Cancel</Button>
			<Button variant="destructive" disabled={deleteBusy} onclick={confirmDelete}>
				{deleteBusy ? 'Deleting…' : 'Delete'}
			</Button>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
