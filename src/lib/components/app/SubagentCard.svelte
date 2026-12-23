<script lang="ts" module>
	/** Folded or not, by where the card sits; kept while moving between chats. */
	const folded = $state({ beside: false, inline: true });
</script>

<script lang="ts">
	import { tick, untrack } from 'svelte';
	import { fade } from 'svelte/transition';
	import { toast } from 'svelte-sonner';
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
	import {
		codingSubagentActivity,
		refreshCodingSubagent
	} from '$lib/state/coding-subagent-activity.svelte.js';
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
	import SubagentImages from './SubagentImages.svelte';
	import { jumpToSubagent } from './subagent-jump.js';
	import { codingSubagentHref, subagentHref, subagentLink } from './subagent-links.js';

	/**
	 * The current turn's subagents: a list of all of them, and what the selected
	 * one is doing (its latest steps and the images it looked at) or came back
	 * with. It selects one that fails or goes quiet by itself (see `advanceFocus`).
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

	/** From this many on, finished subagents share one row with their count. */
	const GROUP_DONE_FROM = 8;
	/** How long the finished batch stays open before it folds to one line. */
	const FOLD_AFTER_MS = 10_000;
	/** Its full width, and the least it needs beside the composer. */
	const WIDTH = 340;
	const MIN_WIDTH = 240;
	const MARGIN = 16;

	type Item = { id: string; call: SubagentCall; view: SubagentView; status: SubagentStatus };

	const views = $derived(
		calls.map((call) => ({
			call,
			view: call.native
				? subagentView(call, liveSubagent(conversationId, call.toolCallId))
				: subagentView(call, null, codingSubagentActivity(conversationId, call.toolCallId))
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

	/** A coding task's subagent works in a chat of its own; null where that can't be read. */
	const codingHref = (call: SubagentCall) =>
		call.part.toolName === CODING_SUBAGENT_TOOL
			? codingSubagentHref(conversationId, call.toolCallId, call.part.input)
			: null;
	// The chat only says that a coding agent moved on; its steps and images are read from T3.
	$effect(() => {
		if (!visible) return;
		for (const call of calls) {
			if (call.native || !codingHref(call)) continue;
			const { progress, activeAt } = (call.part.input ?? {}) as Record<string, unknown>;
			refreshCodingSubagent(
				conversationId,
				call.toolCallId,
				JSON.stringify([call.part.state, progress, activeAt])
			);
		}
	});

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
	const shown = $derived(pickedItem ?? items.find((item) => item.id === focus.id) ?? items[0]);

	const done = $derived(items.filter((item) => item.status === 'done'));
	let doneExpanded = $state(false);
	const groupable = $derived(items.length >= GROUP_DONE_FROM && done.length > 1);
	const grouped = $derived(groupable && !doneExpanded);
	const rows = $derived(grouped ? items.filter((item) => item.status !== 'done') : items);
	const summary = $derived(statusSummary(items.map((item) => item.status)));
	const problems = $derived(
		items.filter((item) => item.status === 'failed' || item.status === 'quiet')
	);
	/** In the header and the folded line: the problems, or how it all went. */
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
	/** One icon for the whole batch: at work, or how it went. */
	const overall = $derived<SubagentStatus>(
		anyRunning
			? 'working'
			: items.some((item) => item.status === 'failed')
				? 'failed'
				: done.length > 0
					? 'done'
					: 'stopped'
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

	function fold(on: boolean) {
		const focused = anchor?.contains(document.activeElement);
		folded[place] = on;
		foldedAtEnd = false;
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

	function pick(item: Item) {
		if (isFolded) fold(false);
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
		} else {
			href = codingHref(call);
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

	/** What a list row says under the title: the step at work, else how it went. */
	function rowText({ view, status }: Item): string {
		if (status === 'starting') return 'Handing off the task…';
		if (status === 'working') {
			return opensImage(view) ? view.images.at(-1)!.name : (view.steps.at(-1)?.text ?? 'Working…');
		}
		const time = elapsed(view);
		if (status === 'done' && time) return `Done in ${time}`;
		return LABEL[status];
	}

	/** The latest thing each working subagent looked at, for the folded line. */
	const glances = $derived(
		items
			.filter((item) => isRunning(item.status))
			.flatMap((item) => {
				const image = item.view.images.at(-1);
				return image ? [{ item, image }] : [];
			})
			.slice(0, 3)
	);

	/** The latest step opened the latest image. */
	function opensImage({ steps, images }: SubagentView): boolean {
		const image = images.at(-1);
		return !!image && !!steps.at(-1)?.text.endsWith(image.name);
	}
	/** The steps under the images; the one that opened the shown image says nothing new. */
	const stepsBelow = (view: SubagentView) =>
		opensImage(view) ? view.steps.slice(0, -1) : view.steps;

	/** Whether the list goes on below: it fades out there. */
	let listGoesOn = $state(false);
	function watchList(list: HTMLElement) {
		const update = () => (listGoesOn = list.scrollHeight - list.scrollTop - list.clientHeight > 4);
		const observer = new ResizeObserver(update);
		observer.observe(list);
		for (const child of list.children) observer.observe(child);
		list.addEventListener('scroll', update, { passive: true });
		return () => {
			observer.disconnect();
			list.removeEventListener('scroll', update);
		};
	}

	const anyImages = $derived(items.some((item) => item.view.images.length > 0));

	/** Keeps the selected row in sight when the card moves on by itself. */
	const keepInView = (selected: boolean) => (row: HTMLElement) => {
		const list = row.parentElement;
		if (!selected || !list) return;
		const top = row.offsetTop - list.offsetTop;
		if (top < list.scrollTop) list.scrollTop = top;
		else if (top + row.offsetHeight > list.scrollTop + list.clientHeight)
			list.scrollTop = top + row.offsetHeight - list.clientHeight;
	};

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

{#snippet stopButton(item: Item)}
	<button
		type="button"
		class={cn(iconButton, 'gap-1.5 border px-2.5 text-xs')}
		{@attach keepFocus}
		aria-label={`Stop ${item.view.title}`}
		title="Stop this subagent"
		aria-disabled={stopping === item.id}
		onclick={() => void stop(item)}
	>
		{#if stopping === item.id}
			<Loader2Icon class="size-3.5 animate-spin motion-reduce:animate-none" />
		{:else}
			<SquareIcon class="size-2.5 fill-current" strokeWidth={3} />
		{/if}
		{stopping === item.id ? 'Stopping…' : 'Stop'}
	</button>
{/snippet}

{#snippet header()}
	<div
		class={cn(
			'flex min-h-10 shrink-0 items-center gap-1 py-1 pr-1.5 pl-3',
			!isFolded && 'border-b'
		)}
	>
		<!-- Open, each row at work spins already. -->
		{#if isFolded || !anyRunning || items.length === 1}
			<span class="flex size-5 shrink-0 items-center justify-center" aria-hidden="true">
				{@render statusIcon(overall)}
			</span>
		{/if}
		{#if isFolded}
			<button
				type="button"
				class="min-w-0 flex-1 truncate rounded px-1.5 py-1 text-left text-[13px] focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none pointer-coarse:py-2.5"
				onclick={openHeadline}
			>
				{#if detail && !beside}
					<span class="@max-lg:hidden">{detail}</span>
					<!-- Narrow: the counts fit, half a title says nothing. -->
					<span class="@lg:hidden">{items.length > 1 ? headline : detail}</span>
				{:else}
					{headline}
				{/if}
			</button>
			{#if !beside}
				{#each glances as { item, image }, i (item.id)}
					<button
						type="button"
						class={cn(
							'aspect-video h-7 shrink-0 overflow-hidden rounded border bg-muted transition hover:border-foreground/40 focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none',
							i > 1 && '@max-lg:hidden'
						)}
						title={item.view.title}
						aria-label={`See what ${item.view.title} looks at`}
						onclick={() => pick(item)}
					>
						<img src={image.thumbUrl} alt="" class="size-full object-cover" />
					</button>
				{/each}
			{/if}
		{:else if items.length === 1 && shown}
			<p class="min-w-0 flex-1 truncate px-1.5 text-sm font-medium" title={shown.view.title}>
				{shown.view.title}
			</p>
		{:else}
			<p class="min-w-0 flex-1 truncate px-1.5 text-[13px] font-medium">
				{items.length} subagents
				<span class="ml-1 font-normal text-muted-foreground">{summary}</span>
			</p>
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
				class={cn(iconButton, 'text-muted-foreground hover:text-foreground')}
				aria-label="Close subagents"
				title="Close"
				onclick={() => (closedBatch = batch)}
			>
				<XIcon class="size-3.5" />
			</button>
		{/if}
	</div>
{/snippet}

{#snippet row(item: Item)}
	{@const selected = item === shown}
	{@const image = item.view.images.at(-1)}
	<button
		type="button"
		class={cn(
			'flex w-full min-w-0 shrink-0 items-center gap-2 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none focus-visible:ring-inset',
			selected && 'bg-accent ring-1 ring-foreground/30 ring-inset hover:bg-accent'
		)}
		aria-label={`${item.view.title}: ${LABEL[item.status]}`}
		aria-pressed={selected}
		{@attach keepInView(selected)}
		onclick={() => pick(item)}
	>
		<span class="flex size-4 shrink-0 items-center justify-center self-start pt-0.5">
			{@render statusIcon(item.status)}
		</span>
		<span class="min-w-0 flex-1">
			<!-- The selected one's whole title: the details beside the list don't repeat it. -->
			<span
				class={cn(
					'leading-[1.125rem]',
					selected ? 'line-clamp-2 font-medium break-words' : 'block truncate'
				)}>{item.view.title}</span
			>
			<span
				class={cn(
					'block truncate text-xs leading-4 text-muted-foreground',
					item.status === 'failed' && 'text-destructive',
					item.status === 'quiet' && 'text-warning-foreground'
				)}>{rowText(item)}</span
			>
		</span>
		{#if image}
			<img
				src={image.thumbUrl}
				alt=""
				class="aspect-video h-8 shrink-0 rounded border bg-muted object-cover"
			/>
		{:else if anyImages}
			<!-- Keeps the text of all rows as wide. -->
			<span class="aspect-video h-8 shrink-0"></span>
		{/if}
	</button>
{/snippet}

{#snippet details(item: Item)}
	{@const text = item.status === 'done' || item.status === 'failed' ? item.view.activity : null}
	{@const links = chatLinks(item)}
	{@const steps = stepsBelow(item.view)}
	<!-- Where it's wide (a single subagent above the composer), the images sit left of the text. -->
	<div
		class={cn(
			'flex min-w-0 flex-col gap-2 px-3 py-2.5',
			item.view.images.length > 0 &&
				'@lg/details:grid @lg/details:grid-cols-[3fr_2fr] @lg/details:grid-rows-[auto_auto_1fr] @lg/details:gap-x-4'
		)}
	>
		<p class="truncate text-xs leading-4 tabular-nums">
			{@render statusLine(item)}
			{#if item.view.stepCount}
				<span class="text-muted-foreground">
					· {item.view.stepCount}
					{item.view.stepCount === 1 ? 'step' : 'steps'}
				</span>
			{/if}
		</p>
		{#key item.id}
			<SubagentImages
				images={item.view.images}
				live={isRunning(item.status)}
				class="@lg/details:col-start-1 @lg/details:row-span-3 @lg/details:row-start-1"
			/>
		{/key}
		{#if text}
			<p
				class={cn(
					'line-clamp-4 text-xs leading-[1.125rem] break-words',
					item.status === 'failed' ? 'text-foreground' : 'text-muted-foreground'
				)}
			>
				{text}
			</p>
		{:else if steps.length > 0}
			<ol class="flex flex-col gap-1 text-xs leading-4 text-muted-foreground">
				{#each steps as step, i (i)}
					{@const latest = i === steps.length - 1}
					<li
						class={cn(
							'min-w-0',
							latest ? 'line-clamp-2 break-words text-foreground' : 'truncate',
							latest && item.view.images.length > 0 && 'line-clamp-1 @lg/details:line-clamp-2',
							// Under a large image there is only room for the step at work.
							!latest && item.view.images.length > 0 && 'hidden @lg/details:block'
						)}
						title={step.text}
					>
						{step.text}
					</li>
				{/each}
			</ol>
		{/if}
		<div class="flex min-h-7 items-center gap-x-4">
			<AgentRowLinks {links} />
			<button
				type="button"
				class="mt-0.5 rounded py-0.5 text-[13px] text-foreground/80 underline-offset-2 hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none pointer-coarse:py-2"
				onclick={() => void jump(item)}>Show in chat</button
			>
			{#if stoppable(item)}<span class="ml-auto">{@render stopButton(item)}</span>{/if}
		</div>
	</div>
{/snippet}

<div bind:this={anchor} class={beside ? 'contents' : visible ? '@container mb-2' : 'hidden'}>
	{#if visible && shown}
		<div
			role="group"
			aria-label={`Subagents: ${summary}`}
			class={cn(
				'flex flex-col overflow-hidden border bg-popover text-[13px] text-popover-foreground',
				beside
					? 'absolute bottom-4 left-full z-10 max-h-[min(75dvh,42rem)] rounded-xl shadow-[0_6px_20px_rgb(0_0_0/0.1)]'
					: 'max-h-[min(68dvh,36rem)] rounded-2xl shadow-xs @xl:max-h-[min(55dvh,26rem)]'
			)}
			style:width={beside
				? isFolded
					? 'max-content'
					: `${Math.min(WIDTH, gutter - MARGIN)}px`
				: undefined}
			style:max-width={beside ? `${Math.min(WIDTH, gutter - MARGIN)}px` : undefined}
			transition:fade={{ duration: reduceMotion ? 0 : 150 }}
			onpointerenter={() => (inside = true)}
			onpointerleave={() => (inside = false)}
			onfocusin={() => (inside = true)}
			onfocusout={() => (inside = false)}
		>
			{@render header()}
			{#if !isFolded}
				<!-- The list on top and the selected one below it; side by side where that fits. -->
				<div class={cn('flex min-h-0 flex-col', !beside && items.length > 1 && '@xl:flex-row')}>
					{#if items.length > 1}
						<div
							{@attach watchList}
							class={cn(
								'flex shrink-0 flex-col gap-0.5 overflow-y-auto overscroll-contain border-b p-1.5',
								beside ? 'max-h-56' : 'max-h-[12.5rem]',
								listGoesOn &&
									'[mask-image:linear-gradient(to_bottom,black_calc(100%-2rem),transparent)]',
								!beside && '@xl:max-h-none @xl:w-[45%] @xl:border-r @xl:border-b-0'
							)}
						>
							{#each rows as item (item.id)}{@render row(item)}{/each}
							{#if groupable}
								<button
									type="button"
									class="flex shrink-0 items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-muted-foreground transition-colors hover:bg-accent/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none focus-visible:ring-inset pointer-coarse:py-2.5"
									aria-expanded={doneExpanded}
									onclick={() => (doneExpanded = !doneExpanded)}
								>
									<span class="flex size-4 shrink-0 items-center justify-center">
										{@render statusIcon('done')}
									</span>
									{doneExpanded ? 'Hide finished ones' : `${done.length} done, show each`}
								</button>
							{/if}
						</div>
					{/if}
					<div class="@container/details min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain">
						{@render details(shown)}
					</div>
				</div>
			{/if}
		</div>
	{/if}
</div>
<span class="sr-only" aria-live="polite">{visible ? quietNotice : ''}</span>
