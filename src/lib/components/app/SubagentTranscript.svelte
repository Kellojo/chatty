<script lang="ts">
	import { untrack } from 'svelte';
	import { resolve } from '$app/paths';
	import { toast } from 'svelte-sonner';
	import LoaderCircleIcon from '@lucide/svelte/icons/loader-circle';
	import SquareIcon from '@lucide/svelte/icons/square';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import {
		ChatContainer,
		ChatContainerContent,
		type ChatContainerContext
	} from '$lib/components/ai/chat-container/index.js';
	import {
		setToolImageSource,
		setToolOutputLoader,
		type ToolImageSource,
		type ToolOutputLoader
	} from '$lib/components/ai/tool-call-card/tool-output-context.js';
	import AgentRunStatus from '$lib/components/app/AgentRunStatus.svelte';
	import LiveElapsed from '$lib/components/app/LiveElapsed.svelte';
	import MessageTimeline from '$lib/components/app/MessageTimeline.svelte';
	import PageHeader from '$lib/components/app/PageHeader.svelte';
	import ThinkingIndicator from '$lib/components/app/ThinkingIndicator.svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import { formatDateTime } from '$lib/datetime.js';
	import { formatElapsed } from '$lib/formats.js';
	import { readableErrorText } from '$lib/error-text.js';
	import type { SubagentInfo, SubagentTranscript } from '$lib/subagent-tool.js';
	import { chatMessageToUIMessage, type ChatMessage } from '$lib/types.js';
	import type { TimeFormat } from '$lib/user-settings.js';

	/**
	 * A subagent's transcript: what it was asked, every step it took and its
	 * report. Read-only; it follows the subagent live while it works.
	 */
	let {
		subagent: initialSubagent,
		messages: initialMessages,
		timeFormat,
		conversationId,
		source,
		pollMs = 1500,
		stopUrl = null,
		loadOutput,
		imageSource
	}: {
		subagent: SubagentInfo;
		messages: ChatMessage[];
		timeFormat: TimeFormat;
		/** The conversation its files and images belong to. */
		conversationId: string;
		/** Returns the current `SubagentTranscript`, polled while it works. */
		source: string;
		pollMs?: number;
		/** Where to stop it; null when it can't be stopped on its own. */
		stopUrl?: string | null;
		/** Fetches a step's output when it's opened, for transcripts that leave outputs out. */
		loadOutput?: ToolOutputLoader;
		/** Where the images its steps opened are; without it they aren't shown. */
		imageSource?: ToolImageSource;
	} = $props();

	untrack(() => {
		if (loadOutput) setToolOutputLoader(loadOutput);
		if (imageSource) setToolImageSource(imageSource);
	});

	let subagent = $state.raw(untrack(() => initialSubagent));
	let messages = $state.raw(untrack(() => initialMessages));
	let scroll = $state<ChatContainerContext>();
	let stopping = $state(false);
	const MAX_POLL_MS = 30_000;
	/** Answers that won't change by asking again, unlike an expired session, a rejected token (403) or a busy server. */
	const GONE = new Set([404, 409, 410]);

	const running = $derived(subagent.status === 'running');
	const uiMessages = $derived(messages.map(chatMessageToUIMessage));
	const messageTimes = $derived(new Map(messages.map((m) => [m.id, m.createdAt])));
	const duration = $derived(
		subagent.endedAt ? formatElapsed(subagent.endedAt - subagent.startedAt) : null
	);
	const backHref = $derived(
		subagent.parentIsChat ? resolve('/(app)/chat/[id]', { id: subagent.parentId }) : null
	);

	// Live subagents open at the newest output and follow it; finished ones open at the top.
	const initialScroll = untrack(() => subagent.status === 'running') ? 'instant' : false;
	$effect(() => {
		const ctx = scroll;
		if (initialScroll === false && ctx) untrack(() => ctx.stopScroll());
	});

	const waitingSince = $derived(messages.at(-1)?.createdAt ?? subagent.startedAt);
	/** A step at work says so itself. */
	const stepRunning = $derived.by(() => {
		const last = messages.at(-1)?.parts.at(-1) as { state?: string } | undefined;
		return last?.state === 'input-available' || last?.state === 'input-streaming';
	});

	/** Polls in a row that brought nothing: the transcript may be behind. */
	let missed = $state(0);
	/** Why there is nothing more to come (it was deleted, its environment disabled): asking again won't help. */
	let gone = $state<string | null>(null);
	const unreachable = $derived(running && !gone && missed >= 3);

	async function refresh() {
		const res = await fetch(source).catch(() => null);
		const body = (await res?.json().catch(() => null)) as
			(SubagentTranscript & { message?: string }) | null | undefined;
		if (res?.ok && body) {
			missed = 0;
			subagent = body.subagent;
			messages = body.messages;
		} else if (res && GONE.has(res.status)) {
			// A conflict says what's in the way (its environment is disabled, say).
			gone = (res.status === 409 && body?.message) || "This subagent's chat is no longer available";
		} else {
			missed++;
		}
	}

	// Hidden conversations publish no chat events: follow a working subagent by polling,
	// less often while nothing answers and not at all in a background tab.
	const following = $derived(running && !gone);
	$effect(() => {
		if (!following) return;
		let stopped = false;
		let timer: ReturnType<typeof setTimeout>;
		const next = () => {
			const delay = Math.min(pollMs * 2 ** Math.max(0, missed - 2), MAX_POLL_MS);
			timer = setTimeout(async () => {
				if (!document.hidden) await refresh();
				if (!stopped) next();
			}, delay);
		};
		untrack(next);
		// Back in the tab: what's shown may be old, so don't wait for the next poll.
		const shown = () => {
			if (!document.hidden) void refresh();
		};
		document.addEventListener('visibilitychange', shown);
		return () => {
			stopped = true;
			document.removeEventListener('visibilitychange', shown);
			clearTimeout(timer);
		};
	});

	async function stop() {
		if (stopping || !stopUrl) return;
		stopping = true;
		try {
			const res = await fetch(stopUrl, { method: 'POST' }).catch(() => null);
			if (!res?.ok) toast.error('Could not stop the subagent');
			await refresh();
		} finally {
			stopping = false;
		}
	}

	const statusForBadge = $derived(
		subagent.status === 'completed'
			? 'success'
			: subagent.status === 'running'
				? 'running'
				: 'failed'
	);
</script>

<svelte:head><title>Subagent · {subagent.description} · Chatty</title></svelte:head>

<div class="relative flex min-h-0 flex-1 flex-col">
	<div
		class="mx-auto w-full max-w-4xl shrink-0 center-in-viewport px-4 pt-3 sm:pt-4 md:px-6 md:pt-6"
	>
		<div class="flex flex-col gap-2 sm:gap-4">
			<PageHeader
				title={subagent.description}
				back={backHref ? { href: backHref, label: subagent.parentTitle } : undefined}
			>
				{#snippet badges()}
					{#if running && gone}
						<span
							class="inline-flex items-center rounded-full bg-muted px-2 text-xs leading-5 font-medium text-muted-foreground ring-1 ring-border ring-inset"
							>Status unknown</span
						>
					{:else}
						<AgentRunStatus status={statusForBadge} stopped={subagent.status === 'stopped'} label />
					{/if}
				{/snippet}
				{#snippet description()}
					<span class="whitespace-nowrap"
						>Started {formatDateTime(subagent.startedAt, timeFormat)}</span
					>
					{#if duration}
						<span class="whitespace-nowrap">· took {duration}</span>
					{:else if following}
						<span class="whitespace-nowrap"
							>· working for <LiveElapsed since={subagent.startedAt} /></span
						>
					{/if}
					<!-- What this page is: a record of work done elsewhere, not a chat to continue. -->
					<span class="mt-0.5 block"
						>Read-only. {running ? 'Reports' : 'Reported'} back to “{subagent.parentTitle}”.</span
					>
				{/snippet}
				{#snippet actions()}
					{#if running && stopUrl}
						<Button
							variant="outline"
							aria-disabled={stopping}
							class="text-destructive hover:text-destructive aria-disabled:pointer-events-none aria-disabled:opacity-60 max-sm:h-8 max-sm:px-3"
							onclick={stop}
						>
							{#if stopping}
								<LoaderCircleIcon class="size-4 animate-spin motion-reduce:animate-none" />
							{:else}
								<SquareIcon class="size-4 fill-destructive text-destructive" />
							{/if}
							{stopping ? 'Stopping…' : 'Stop'}
						</Button>
					{/if}
				{/snippet}
			</PageHeader>
			{#if subagent.status === 'failed' && subagent.error}
				<div
					class="flex items-start gap-2 rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
					role="alert"
				>
					<TriangleAlertIcon class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
					<p class="min-w-0 wrap-break-word whitespace-pre-wrap">
						{readableErrorText(subagent.error)}
					</p>
				</div>
			{:else if subagent.status === 'stopped'}
				<p class="text-sm text-muted-foreground">Stopped before it finished.</p>
			{/if}
		</div>
	</div>

	<ChatContainer
		bind:context={scroll}
		initial={initialScroll}
		aria-busy={following}
		aria-label="Subagent transcript"
		tabindex={0}
		class="min-h-0 flex-1 [scrollbar-gutter:stable_both-edges] [mask-image:linear-gradient(to_bottom,transparent,black_1rem,black_calc(100%-2rem),transparent)] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset"
	>
		<ChatContainerContent>
			{#if uiMessages.length > 0}
				<h2 class="sr-only">Transcript</h2>
				<MessageTimeline
					messages={uiMessages}
					streaming={following}
					{timeFormat}
					{messageTimes}
					{conversationId}
					class="max-w-4xl px-4 pt-4 md:px-6"
				/>
			{/if}
			<!-- Polled, not streamed: while it works there is always a next step coming. -->
			{#if following && !unreachable && !stepRunning}
				<ThinkingIndicator
					since={waitingSince}
					class="mx-auto w-full max-w-4xl center-in-viewport px-4 pt-2 md:px-6"
				/>
			{:else if uiMessages.length === 0}
				<p
					class="mx-auto w-full max-w-4xl center-in-viewport px-4 text-sm text-muted-foreground md:px-6"
				>
					No transcript recorded for this subagent.
				</p>
			{/if}
			<div class="h-[calc(4rem+env(safe-area-inset-bottom))] shrink-0" aria-hidden="true"></div>
		</ChatContainerContent>
	</ChatContainer>

	<!--
		Over the transcript's empty end, so it never moves what's being read. Mounted before it
		says anything, so screen readers announce it.
	-->
	<div
		role="status"
		class="pointer-events-none absolute inset-x-0 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] mx-auto flex w-full max-w-4xl center-in-viewport justify-center px-4 md:px-6"
	>
		{#if following ? unreachable : running}
			<p
				class="flex items-center gap-2 rounded-xl border bg-popover px-4 py-2 text-sm text-popover-foreground shadow-md"
			>
				{#if gone}
					No more updates. {gone}
				{:else}
					<LoaderCircleIcon
						class="size-4 shrink-0 animate-spin text-muted-foreground motion-reduce:animate-none"
						aria-hidden="true"
					/>
					Can't reach the subagent. Trying again soon…
				{/if}
			</p>
		{/if}
	</div>
</div>
