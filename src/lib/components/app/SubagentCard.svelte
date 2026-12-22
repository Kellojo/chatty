<script lang="ts" module>
	/** Folded or not, by where the card sits; kept while moving between chats. */
	const folded = $state({ beside: false, inline: true });
</script>

<script lang="ts">
	import { onDestroy, tick, untrack } from 'svelte';
	import { fade } from 'svelte/transition';
	import { toast } from 'svelte-sonner';
	import ArrowUpIcon from '@lucide/svelte/icons/arrow-up';
	import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
	import ChevronUpIcon from '@lucide/svelte/icons/chevron-up';
	import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
	import CircleDashedIcon from '@lucide/svelte/icons/circle-dashed';
	import CircleSlashIcon from '@lucide/svelte/icons/circle-slash';
	import HourglassIcon from '@lucide/svelte/icons/hourglass';
	import Loader2Icon from '@lucide/svelte/icons/loader-2';
	import SquareIcon from '@lucide/svelte/icons/square';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import XIcon from '@lucide/svelte/icons/x';
	import { formatElapsed } from '$lib/formats.js';
	import { now } from '$lib/state/now.svelte.js';
	import { followSubagent, liveSubagent } from '$lib/state/subagent-live.svelte.js';
	import {
		advanceFocus,
		isRunning,
		NO_FOCUS,
		statusSummary,
		subagentStatus,
		subagentView,
		type SubagentCall,
		type SubagentFocus,
		type SubagentStatus,
		type SubagentView
	} from '$lib/subagent-overview.js';
	import { CODING_SUBAGENT_TOOL, parseSubagentToolResult } from '$lib/subagent-tool.js';
	import { cn } from '$lib/utils.js';
	import AgentRowLinks from '$lib/components/ai/tool-call-card/AgentRowLinks.svelte';
	import { jumpToSubagent } from './subagent-jump.js';
	import { codingSubagentHref, subagentHref, subagentLink } from './subagent-links.js';

	/**
	 * The current turn's subagents, one at a time: what the shown one is doing
	 * (or came back with), and an icon per subagent to look at another. It moves
	 * to one that fails or goes quiet by itself (see `advanceFocus`).
	 *
	 * Sits in the composer's row: beside the composer where the pane has room on
	 * its right, else above it, folded to one line. It shows up once a subagent
	 * works, and stays until the next message or until it's closed.
	 */
	let {
		calls,
		conversationId,
		scrollEl,
		inlineOnly = false,
		onjump
	}: {
		calls: SubagentCall[];
		conversationId: string;
		/** The transcript's scroll container, to show a subagent's row in it. */
		scrollEl: HTMLElement | null;
		/** Never beside the composer (the canvas view needs that space). */
		inlineOnly?: boolean;
		/** Called before scrolling to a row. */
		onjump?: () => void | Promise<void>;
	} = $props();

	/** From this many on, finished subagents share one icon with their count. */
	const GROUP_DONE_FROM = 8;
	/** How long the finished batch stays open before it folds to one line. */
	const FOLD_AFTER_MS = 10_000;
	/** Its full width, and the least it needs beside the composer. */
	const WIDTH = 288;
	const MIN_WIDTH = 240;
	const MARGIN = 16;

	type Item = { id: string; call: SubagentCall; view: SubagentView; status: SubagentStatus };

	const views = $derived(
		calls.map((call) => ({
			call,
			view: subagentView(call, call.native ? liveSubagent(conversationId, call.toolCallId) : null)
		}))
	);
	const anyRunning = $derived(views.some(({ view }) => view.phase === 'running'));
	// The clock only ticks while something runs.
	const at = $derived(anyRunning ? now() : Date.now());
	const items = $derived<Item[]>(
		views.map(({ call, view }) => ({
			id: call.toolCallId,
			call,
			view,
			status: subagentStatus(view, call.native, at)
		}))
	);
	const batch = $derived(calls.map((call) => call.toolCallId).join(' '));

	// Native subagents report progress only when asked: follow the ones still at work.
	const followed = $derived(
		calls
			.filter((call) => call.native && call.active && call.part.output === undefined)
			.map((call) => call.toolCallId)
			.join(' ')
	);
	$effect(() => {
		const ids = followed ? followed.split(' ') : [];
		const stops = ids.map((id) => followSubagent(conversationId, id));
		return () => stops.forEach((stop) => stop());
	});

	/** Only for a batch seen at work: an old chat's finished subagents don't bring it back. */
	let seenWorking = $state(false);
	/** The batch closed with ✕; more subagents bring the card back. */
	let closedBatch = $state<string | null>(null);
	$effect(() => {
		if (anyRunning) seenWorking = true;
		else if (calls.length === 0) seenWorking = false;
	});
	const visible = $derived(items.length > 0 && seenWorking && closedBatch !== batch);

	// ── which one it shows ───────────────────────────────────────────────────
	let focus = $state.raw<SubagentFocus>(NO_FOCUS);
	$effect(() => {
		const time = at;
		const list = items;
		untrack(() => (focus = advanceFocus(focus, list, time)));
	});
	/** Clicked: stays shown whatever happens. */
	let picked = $state<string | null>(null);
	/** Gone once its turn is: the next batch starts afresh. */
	const pickedItem = $derived(items.find((item) => item.id === picked));
	/** Pointed at or focused: shown for as long. */
	let previewed = $state<string | null>(null);
	const shown = $derived(
		items.find((item) => item.id === previewed) ??
			pickedItem ??
			items.find((item) => item.id === focus.id) ??
			items[0]
	);

	const done = $derived(items.filter((item) => item.status === 'done'));
	let doneExpanded = $state(false);
	const groupable = $derived(items.length >= GROUP_DONE_FROM && done.length > 1);
	const grouped = $derived(groupable && !doneExpanded);
	const icons = $derived(grouped ? items.filter((item) => item.status !== 'done') : items);
	const summary = $derived(statusSummary(items.map((item) => item.status)));
	const problems = $derived(
		items.filter((item) => item.status === 'failed' || item.status === 'quiet')
	);
	/** Beside the icons, in the folded line: the problems, or how it all went. */
	const headline = $derived.by(() => {
		if (!anyRunning && items.length > 1)
			return beside ? summary : `${items.length} subagents: ${summary}`;
		if (!anyRunning) return `Subagent ${summary.replace(/^1 /, '')}`;
		return problems.length > 0 ? statusSummary(problems.map((item) => item.status)) : summary;
	});
	/** The same with names, where the line has room: "Compare fans failed, 1 more needs a look". */
	const detail = $derived.by(() => {
		if (!anyRunning) return null;
		const [first, ...more] = problems;
		if (!first) return shown ? `${headline} · ${shown.view.title}` : null;
		const what = first.status === 'failed' ? 'failed' : 'has gone quiet';
		const rest =
			more.length === 0
				? ''
				: `, ${more.length} more ${more.length === 1 ? 'needs' : 'need'} a look`;
		return `${first.view.title} ${what}${rest}`;
	});
	/** One icon for how the finished batch went. */
	const outcome = $derived<SubagentStatus>(
		items.some((item) => item.status === 'failed') ? 'failed' : done.length > 0 ? 'done' : 'stopped'
	);

	// ── where it sits ────────────────────────────────────────────────────────
	let anchor = $state<HTMLElement | null>(null);
	/** Free width right of the composer's row. */
	let gutter = $state(0);
	$effect(() => {
		const row = anchor?.parentElement;
		const pane = row?.parentElement;
		if (!row || !pane) return;
		const measure = () => {
			gutter = pane.getBoundingClientRect().right - row.getBoundingClientRect().right;
		};
		const observer = new ResizeObserver(measure);
		observer.observe(pane);
		observer.observe(row);
		measure();
		return () => observer.disconnect();
	});
	const beside = $derived(!inlineOnly && gutter >= MIN_WIDTH + MARGIN);
	const place = $derived(beside ? 'beside' : 'inline');

	/** The finished batch folds by itself, unless it's being looked at. */
	let foldedAtEnd = $state(false);
	let inside = $state(false);
	$effect(() => {
		if (anyRunning || !visible) {
			foldedAtEnd = false;
			return;
		}
		if (inside || pickedItem) return;
		const timer = setTimeout(() => (foldedAtEnd = true), FOLD_AFTER_MS);
		return () => clearTimeout(timer);
	});
	const isFolded = $derived(folded[place] || (foldedAtEnd && !pickedItem));
	/** Nothing to switch between: its actions fit beside the status, without a footer. */
	const single = $derived(!isFolded && items.length === 1);

	function fold(on: boolean) {
		const focused = anchor?.contains(document.activeElement);
		folded[place] = on;
		foldedAtEnd = false;
		endPreview();
		if (on) picked = null;
		// Opening a finished batch: what went wrong is what there is to look at.
		else if (!anyRunning) picked = items.find((item) => item.status === 'failed')?.id ?? picked;
		// The control used may be gone in the other form.
		if (focused)
			void tick().then(() => {
				if (!anchor?.contains(document.activeElement)) foldButton?.focus();
			});
	}

	let foldButton = $state<HTMLElement | null>(null);
	/** Stop goes away once its subagent ends; keyboard focus moves on instead of getting lost. */
	function keepFocus(button: HTMLElement) {
		let focused = false;
		const update = (e: FocusEvent) => {
			// Removing the button blurs it without a new target.
			if (e.type === 'focus' || e.relatedTarget) focused = e.type === 'focus';
		};
		button.addEventListener('focus', update);
		button.addEventListener('blur', update);
		return () => {
			if (focused) foldButton?.focus();
		};
	}

	/** Sweeping across the icons shouldn't flicker through every subagent. */
	const HOVER_DELAY_MS = 80;
	let previewTimer: ReturnType<typeof setTimeout> | undefined;
	function preview(item: Item, delay = 0) {
		clearTimeout(previewTimer);
		if (isFolded) return;
		if (delay === 0) previewed = item.id;
		else previewTimer = setTimeout(() => (previewed = item.id), delay);
	}
	function endPreview() {
		clearTimeout(previewTimer);
		previewed = null;
	}
	onDestroy(() => clearTimeout(previewTimer));

	function pick(item: Item) {
		if (isFolded) fold(false);
		endPreview();
		picked = item.id;
	}

	/** The folded line opens on what it talks about. */
	function openHeadline() {
		if (problems[0]) pick(problems[0]);
		else fold(false);
	}

	async function jump(item: Item) {
		await onjump?.();
		if (scrollEl) await jumpToSubagent(scrollEl, item.call.toolCallId, item.call.messageId);
	}

	/** Its own chat, once it has one. */
	function chatLinks({ id, call, status }: Item) {
		let href: string | null = null;
		if (call.native) {
			const chat =
				parseSubagentToolResult(call.part.output)?.conversationId ??
				liveSubagent(conversationId, id)?.id;
			if (chat) href = subagentHref(chat);
		} else if (call.part.toolName === CODING_SUBAGENT_TOOL) {
			href = codingSubagentHref(conversationId, id, call.part.input);
		}
		return href ? [subagentLink(href, isRunning(status))] : [];
	}

	// ── stopping one ─────────────────────────────────────────────────────────
	/** Only Chatty's own subagents can be stopped one by one. */
	const stoppable = (item: Item) =>
		item.call.native && item.status !== 'starting' && isRunning(item.status)
			? (liveSubagent(conversationId, item.id)?.id ?? null)
			: null;
	let stopping = $state<string | null>(null);
	async function stop(item: Item) {
		const id = stoppable(item);
		if (!id || stopping === item.id) return;
		stopping = item.id;
		const res = await fetch(`/api/subagents/${encodeURIComponent(id)}/stop`, {
			method: 'POST'
		}).catch(() => null);
		if (!res?.ok) {
			toast.error('Could not stop the subagent');
			stopping = null;
		}
	}

	/** Failures and endings are announced by the subagent's row; going quiet only shows here. */
	const quietNotice = $derived(
		items
			.filter((item) => item.status === 'quiet')
			.map((item) => `Nothing new from subagent ${item.view.title} for a while`)
			.join('. ')
	);

	const LABEL: Record<SubagentStatus, string> = {
		starting: 'Starting',
		working: 'Working',
		quiet: 'Nothing new for a while',
		done: 'Done',
		failed: 'Failed',
		stopped: 'Stopped'
	};
	const elapsed = (view: SubagentView) =>
		view.startedAt === null
			? null
			: formatElapsed(Math.max(0, (view.endedAt ?? at) - view.startedAt));

	const reduceMotion =
		typeof window !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
	const iconButton =
		'flex h-7 min-w-7 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none pointer-coarse:h-10 pointer-coarse:min-w-9';
</script>

{#snippet statusIcon(status: SubagentStatus)}
	{#if status === 'starting'}
		<CircleDashedIcon
			class="size-3.5 animate-[spin_4s_linear_infinite] text-info motion-reduce:animate-none"
		/>
	{:else if status === 'working'}
		<Loader2Icon
			class="size-3.5 animate-spin text-info motion-reduce:animate-none"
			strokeWidth={2.5}
		/>
	{:else if status === 'quiet'}
		<HourglassIcon class="size-3.5 text-warning-foreground" />
	{:else if status === 'done'}
		<CircleCheckIcon class="size-3.5 text-success" />
	{:else if status === 'failed'}
		<TriangleAlertIcon class="size-3.5 text-destructive" />
	{:else}
		<CircleSlashIcon class="size-3.5 text-muted-foreground" />
	{/if}
{/snippet}

{#snippet statusLine(item: Item)}
	{@const time = elapsed(item.view)}
	{#if item.status === 'starting'}
		<span class="text-muted-foreground">Handing off the task…</span>
	{:else if item.status === 'quiet'}
		<span class="text-warning-foreground">
			Nothing new for {formatElapsed(at - (item.view.activeAt ?? at))}
		</span>
	{:else}
		<span
			class={cn(
				item.status === 'working' && 'text-info-foreground',
				item.status === 'done' && 'text-success-foreground',
				item.status === 'failed' && 'text-destructive',
				item.status === 'stopped' && 'text-muted-foreground'
			)}>{LABEL[item.status]}</span
		>
		{#if time}
			<span class="text-muted-foreground">
				{item.status === 'working' ? 'for' : item.status === 'done' ? 'in' : 'after'}
				{time}
			</span>
		{/if}
	{/if}
{/snippet}

{#snippet actions(shown: Item)}
	<div class="ml-auto flex shrink-0 items-center gap-0.5 self-end">
		{#if !isFolded && stoppable(shown)}
			<button
				type="button"
				class={cn(iconButton, 'gap-1.5 px-2 text-xs')}
				{@attach keepFocus}
				aria-label={`Stop ${shown.view.title}`}
				title="Stop this subagent"
				aria-disabled={stopping === shown.id}
				onclick={() => void stop(shown)}
			>
				{#if stopping === shown.id}
					<Loader2Icon class="size-3.5 animate-spin motion-reduce:animate-none" />
				{:else}
					<SquareIcon class="size-2.5 fill-current" strokeWidth={3} />
				{/if}
				{stopping === shown.id ? 'Stopping…' : 'Stop'}
			</button>
		{/if}
		<button
			type="button"
			class={cn(iconButton, 'text-muted-foreground hover:text-foreground')}
			bind:this={foldButton}
			aria-label={isFolded ? 'Show subagent details' : 'Fold subagents'}
			aria-expanded={!isFolded}
			title={isFolded ? 'Show details' : 'Fold'}
			onclick={() => fold(!isFolded)}
		>
			{#if isFolded}<ChevronUpIcon class="size-4" />{:else}<ChevronDownIcon class="size-4" />{/if}
		</button>
		{#if !anyRunning}
			<button
				type="button"
				class={cn(iconButton, 'ml-1.5 text-muted-foreground hover:text-foreground')}
				aria-label="Close subagents"
				title="Close"
				onclick={() => (closedBatch = batch)}
			>
				<XIcon class="size-3.5" />
			</button>
		{/if}
	</div>
{/snippet}

<div bind:this={anchor} class={beside ? 'contents' : visible ? '@container mb-2' : 'hidden'}>
	{#if visible && shown}
		{@const text =
			shown.status === 'done' || shown.status === 'failed' ? shown.view.activity : null}
		<div
			role="group"
			aria-label={`Subagents: ${summary}`}
			class={cn(
				'flex flex-col overflow-hidden border bg-popover text-[13px] text-popover-foreground',
				beside
					? 'absolute bottom-4 left-full z-10 rounded-xl shadow-[0_6px_20px_rgb(0_0_0/0.1)]'
					: 'rounded-2xl shadow-xs'
			)}
			style:width={beside
				? isFolded
					? 'max-content'
					: `${Math.min(WIDTH, gutter - MARGIN)}px`
				: undefined}
			style:max-width={beside ? `${Math.min(WIDTH, gutter - MARGIN)}px` : undefined}
			transition:fade={{ duration: reduceMotion ? 0 : 150 }}
			onpointerenter={() => (inside = true)}
			onpointerleave={() => {
				inside = false;
				endPreview();
			}}
			onfocusin={() => (inside = true)}
			onfocusout={() => (inside = false)}
		>
			{#if !isFolded}
				<div class="px-3.5 pt-2.5 pb-2">
					<button
						type="button"
						class="group/title flex w-full items-start gap-1.5 rounded text-left text-sm font-medium focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none"
						title="Show it in the chat"
						onclick={() => void jump(shown)}
					>
						<span class="line-clamp-2 min-w-0 flex-1 leading-5 break-words">{shown.view.title}</span
						>
						<ArrowUpIcon
							class="mt-0.5 size-4 shrink-0 text-muted-foreground group-hover/title:text-foreground"
							aria-hidden="true"
						/>
					</button>
					<p class="mt-0.5 flex items-center justify-between gap-3 text-xs leading-4 tabular-nums">
						<span class="min-w-0 truncate">{@render statusLine(shown)}</span>
						{#if single}
							<span class="-my-1.5 -mr-1.5 flex">{@render actions(shown)}</span>
						{:else}
							<span class="shrink-0 text-muted-foreground">
								{#if grouped}
									{done.length} of {items.length} done
								{:else}
									<span class="sr-only">Subagent</span>
									{items.indexOf(shown) + 1} of {items.length}
								{/if}
							</span>
						{/if}
					</p>
					{#if text}
						<p
							class={cn(
								'mt-1.5 line-clamp-4 text-xs leading-[1.125rem] break-words',
								shown.status === 'failed' ? 'text-foreground' : 'text-muted-foreground'
							)}
						>
							{text}
						</p>
					{:else if shown.view.steps.length > 0}
						<ol class="mt-1.5 flex flex-col gap-1 text-xs leading-4 text-muted-foreground">
							{#each shown.view.steps as step, i (step.n ?? step.text)}
								<li
									class={cn('flex gap-2', i === shown.view.steps.length - 1 && 'text-foreground')}
								>
									{#if step.n !== null}<span class="shrink-0 tabular-nums">Step {step.n}</span>{/if}
									<span
										class={cn(
											'min-w-0',
											i === shown.view.steps.length - 1 ? 'line-clamp-2 break-words' : 'truncate'
										)}
										title={step.text}>{step.text}</span
									>
								</li>
							{/each}
						</ol>
					{/if}
					<AgentRowLinks links={chatLinks(shown)} />
				</div>
			{/if}
			{#if !single}
				<div class={cn('flex min-h-9 items-center gap-0.5 px-2 py-1', !isFolded && 'border-t')}>
					{#if isFolded && !anyRunning}
						<span class="flex size-7 shrink-0 items-center justify-center" aria-hidden="true">
							{@render statusIcon(outcome)}
						</span>
					{:else}
						<div
							class={cn(
								'flex min-w-0 flex-wrap items-center gap-0.5',
								isFolded && 'max-w-[70%] shrink-0'
							)}
						>
							{#each icons as item (item.id)}
								<button
									type="button"
									class={cn(
										iconButton,
										!isFolded && item === shown && 'bg-accent ring-1 ring-border'
									)}
									aria-label={`${item.view.title}: ${LABEL[item.status]}`}
									aria-pressed={!isFolded && item === shown}
									title={isFolded ? `${item.view.title}: ${LABEL[item.status]}` : undefined}
									onpointerenter={(e) => {
										if (e.pointerType !== 'touch') preview(item, HOVER_DELAY_MS);
									}}
									onfocus={(e) => {
										if (e.currentTarget.matches(':focus-visible')) preview(item);
									}}
									onblur={endPreview}
									onclick={() => pick(item)}
								>
									{@render statusIcon(item.status)}
								</button>
							{/each}
							{#if groupable}
								<button
									type="button"
									class={cn(iconButton, 'gap-1 px-1.5 text-xs tabular-nums')}
									aria-label={`${done.length} done, show each`}
									aria-expanded={doneExpanded}
									title={doneExpanded ? 'Hide finished ones' : `${done.length} done, show each`}
									onclick={() => (doneExpanded = !doneExpanded)}
								>
									{#if doneExpanded}
										Less
									{:else}
										{@render statusIcon('done')}
										{done.length}
									{/if}
								</button>
							{/if}
						</div>
					{/if}
					{#if isFolded}
						<button
							type="button"
							class="min-w-0 truncate rounded px-1.5 py-1 text-left text-xs focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none pointer-coarse:py-3"
							onclick={openHeadline}
						>
							{#if detail && !beside}
								<span class="@max-lg:hidden">{detail}</span>
								<span class="@lg:hidden">{headline}</span>
							{:else}
								{headline}
							{/if}
						</button>
					{/if}
					{@render actions(shown)}
				</div>
			{/if}
		</div>
	{/if}
</div>
<span class="sr-only" aria-live="polite">{visible ? quietNotice : ''}</span>
