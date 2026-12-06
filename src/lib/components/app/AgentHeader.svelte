<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import ArrowLeftIcon from '@lucide/svelte/icons/arrow-left';
	import BotIcon from '@lucide/svelte/icons/bot';
	import CalendarClockIcon from '@lucide/svelte/icons/calendar-clock';
	import CodeXmlIcon from '@lucide/svelte/icons/code-xml';
	import HandIcon from '@lucide/svelte/icons/hand';
	import HistoryIcon from '@lucide/svelte/icons/history';
	import LoaderCircleIcon from '@lucide/svelte/icons/loader-circle';
	import LockIcon from '@lucide/svelte/icons/lock';
	import MessageCircleIcon from '@lucide/svelte/icons/message-circle';
	import PlayIcon from '@lucide/svelte/icons/play';
	import SlidersHorizontalIcon from '@lucide/svelte/icons/sliders-horizontal';
	import WebhookIcon from '@lucide/svelte/icons/webhook';
	import ZapIcon from '@lucide/svelte/icons/zap';
	import { toast } from 'svelte-sonner';
	import { Button } from '$lib/components/ui/button/index.js';
	import EnabledSwitch from '$lib/components/app/EnabledSwitch.svelte';
	import { agentDisplayName } from '$lib/agent-labels.js';
	import {
		agentHue,
		nextRunPhrase,
		scheduleNamesTime,
		triggerSentence
	} from '$lib/agent-display.js';
	import { formatDateTime } from '$lib/datetime.js';
	import { cn } from '$lib/utils.js';
	import type { TimeFormat } from '$lib/user-settings.js';
	import type { Agent, AgentTriggerType } from '$lib/types.js';
	import { buttonRowClasses, getSidebarState } from './sidebar-state.svelte.js';

	let {
		agent,
		active,
		timeFormat
	}: {
		agent: Agent;
		active: 'setup' | 'runs';
		/** Clock style for the trigger sentence; defaults to the user's setting. */
		timeFormat?: TimeFormat;
	} = $props();

	const TRIGGER_ICONS: Record<AgentTriggerType, typeof BotIcon> = {
		schedule: CalendarClockIcon,
		event: ZapIcon,
		persona: MessageCircleIcon,
		http: WebhookIcon,
		manual: HandIcon
	};

	const format = $derived<TimeFormat>(
		timeFormat ??
			(page.data as { settings?: { timeFormat?: TimeFormat } }).settings?.timeFormat ??
			'auto'
	);
	const showPrivate = $derived(
		agent.private &&
			Boolean((page.data as { privateData?: { enabled?: boolean } }).privateData?.enabled)
	);

	const display = $derived(agentDisplayName(agent.name));
	const builtin = $derived(agent.userId === null);
	const persona = $derived(agent.triggerType === 'persona');
	const AvatarIcon = $derived(
		agent.codingTarget ? CodeXmlIcon : persona ? MessageCircleIcon : BotIcon
	);
	const TriggerIcon = $derived(TRIGGER_ICONS[agent.triggerType] ?? HandIcon);
	const facts = $derived({
		triggerType: agent.triggerType,
		cron: agent.triggerConfig.cron,
		event: agent.triggerConfig.event,
		every: agent.triggerConfig.every
	});
	const when = $derived(
		!agent.enabled
			? persona
				? null
				: 'Won’t run until switched on'
			: agent.nextRunAt
				? `Next ${nextRunPhrase(agent.nextRunAt, format, !scheduleNamesTime(facts))}`
				: null
	);

	const sidebar = getSidebarState();
	const row = $derived(buttonRowClasses(sidebar));
	// The back link clears the floating "open sidebar" button, like PageHeader's.
	const backClear = $derived(
		!sidebar || sidebar.open ? 'ml-9 md:-ml-1 md:h-9' : 'ml-9 md:h-9 md:max-xl:ml-8 xl:-ml-1'
	);

	let runBusy = $state(false);
	let toggleBusy = $state(false);

	async function setEnabled(enabled: boolean) {
		if (toggleBusy) return;
		toggleBusy = true;
		try {
			const res = await fetch(`/api/agents/${agent.id}`, {
				method: 'PATCH',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ enabled })
			});
			if (!res.ok) {
				const body = (await res.json().catch(() => null)) as { message?: string } | null;
				throw new Error(body?.message ?? `Request failed (${res.status})`);
			}
			await invalidateAll();
		} catch (e) {
			toast.error(e instanceof Error ? e.message : 'Failed to update agent');
		} finally {
			toggleBusy = false;
		}
	}

	const tabs = $derived([
		{
			key: 'setup',
			label: 'Setup',
			icon: SlidersHorizontalIcon,
			href: resolve(`/agents/${agent.id}`)
		},
		{ key: 'runs', label: 'Runs', icon: HistoryIcon, href: resolve(`/agents/${agent.id}/runs`) }
	]);

	async function runNow() {
		if (runBusy) return;
		runBusy = true;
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
			runBusy = false;
		}
	}
</script>

<header class="flex flex-col gap-5 {row.lift}">
	<a
		href={resolve('/agents')}
		class="flex h-10 w-fit items-center gap-1 rounded-md px-1 text-sm text-muted-foreground transition-colors hover:text-foreground {backClear}"
	>
		<ArrowLeftIcon class="size-3.5" aria-hidden="true" />
		Agents
	</a>

	<!-- Identity on the left; run and on/off on the right (under it on phones). -->
	<div class="-mt-3 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
		<div class="flex min-w-0 items-start gap-4">
			<div
				class={cn(
					'flex size-14 shrink-0 items-center justify-center rounded-2xl ring-1 ring-inset',
					agentHue(agent.id),
					!agent.enabled && !persona && 'opacity-60 grayscale'
				)}
				aria-hidden="true"
			>
				<AvatarIcon class="size-6" />
			</div>
			<div class="flex min-w-0 flex-col gap-1.5">
				<div class="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
					<h1 class="min-w-0 truncate text-xl leading-7 font-semibold" title={agent.name}>
						{display}
					</h1>
					<div class="flex flex-wrap items-center gap-1.5">
						{#if persona}
							<span
								class="inline-flex items-center rounded-full bg-muted px-2 text-xs leading-5 font-medium text-muted-foreground ring-1 ring-border ring-inset"
								>Persona</span
							>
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
						{#if builtin}
							<span
								class="inline-flex items-center gap-1 rounded-full px-2 text-xs leading-5 font-medium text-foreground/80 ring-1 ring-border ring-inset"
								title="Ships with Chatty; its setup is read-only"
							>
								<LockIcon class="size-3" aria-hidden="true" />Built-in
							</span>
						{/if}
						{#if showPrivate}
							<span
								class="inline-flex items-center gap-1 rounded-full bg-muted px-2 text-xs leading-5 text-muted-foreground ring-1 ring-border ring-inset"
								title="Private agent: its runs only use trusted models"
							>
								<LockIcon class="size-3" aria-hidden="true" />Private
							</span>
						{/if}
					</div>
				</div>
				<!-- When it runs, in one plain sentence, with the next run after it. -->
				<p class="flex min-w-0 items-start gap-2 text-sm leading-5">
					<TriggerIcon class="mt-0.5 size-4 shrink-0 text-foreground/70" aria-hidden="true" />
					<span class="min-w-0">
						<span class="font-medium">{triggerSentence(facts, format)}</span>
						{#if when}
							<span
								class="block text-muted-foreground tabular-nums"
								title={agent.enabled && agent.nextRunAt
									? formatDateTime(agent.nextRunAt, format)
									: undefined}>{when}</span
							>
						{/if}
					</span>
				</p>
			</div>
		</div>
		<div class="flex shrink-0 items-center gap-2 max-sm:pl-[4.5rem]">
			{#if !persona}
				<Button variant="outline" disabled={runBusy} onclick={runNow}>
					{#if runBusy}
						<LoaderCircleIcon class="size-4 animate-spin motion-reduce:animate-none" />
					{:else}
						<PlayIcon class="size-4" />
					{/if}
					Run now
				</Button>
			{/if}
			<EnabledSwitch
				checked={agent.enabled}
				disabled={toggleBusy}
				label="Enable {agent.name}"
				onchange={setEnabled}
			/>
		</div>
	</div>

	<nav class="flex border-b border-border/70" aria-label="Agent">
		<div class="flex gap-1">
			{#each tabs as tab (tab.key)}
				{@const current = tab.key === active}
				<!-- eslint-disable svelte/no-navigation-without-resolve -- href comes from resolve() -->
				<a
					href={tab.href}
					aria-current={current ? 'page' : undefined}
					class={cn(
						'relative -mb-px flex items-center gap-2 rounded-t-md border-b-2 px-3 py-2.5 text-sm whitespace-nowrap transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring md:py-2',
						current
							? 'border-foreground font-medium text-foreground'
							: 'border-transparent text-muted-foreground hover:border-border hover:text-foreground'
					)}
				>
					<tab.icon class="size-4" aria-hidden="true" />
					{tab.label}
				</a>
				<!-- eslint-enable svelte/no-navigation-without-resolve -->
			{/each}
		</div>
	</nav>
</header>
