<script lang="ts">
	import { fade, fly } from 'svelte/transition';
	import ArrowDownIcon from '@lucide/svelte/icons/arrow-down';
	import ArrowUpIcon from '@lucide/svelte/icons/arrow-up';
	import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
	import CircleDashedIcon from '@lucide/svelte/icons/circle-dashed';
	import Loader2Icon from '@lucide/svelte/icons/loader-2';
	import { formatElapsed } from '$lib/formats.js';
	import { now } from '$lib/state/now.svelte.js';
	import { followSubagent, liveSubagent } from '$lib/state/subagent-live.svelte.js';
	import { subagentView, type SubagentCall, type SubagentView } from '$lib/subagent-overview.js';
	import { cn } from '$lib/utils.js';
	import { jumpToSubagent, subagentAnchor } from './subagent-jump.js';

	/**
	 * The subagents at work whose rows are out of view (scrolled past, or pushed
	 * away by what came after), floating beside the chat column. Where the gutter
	 * has room, a small card lists them: the timeline row's spinner, title, time
	 * and step. Narrower, one small pill; hovering, focusing or clicking it lists them.
	 * Clicking one scrolls to its row and opens it. While their rows are on
	 * screen, or once none works, there's nothing.
	 */
	let {
		calls,
		conversationId,
		scrollEl,
		onjump,
		class: className
	}: {
		calls: SubagentCall[];
		conversationId: string;
		scrollEl: HTMLElement | null;
		/** Called before jumping, so the container stops following new output. */
		onjump?: () => void;
		class?: string;
	} = $props();

	/** Rows in the card before the rest fold behind "+N more". */
	const MAX_ROWS = 5;

	const working = $derived(
		calls
			.map((call) => {
				const live = call.native ? liveSubagent(conversationId, call.toolCallId) : null;
				return { call, view: subagentView(call, live) };
			})
			.filter((item) => item.view.phase === 'running')
	);
	/** The ones whose rows can't be seen right now: what this is for. */
	const away = $derived(working.filter((item) => offscreen[item.call.toolCallId]));
	let showAll = $state(false);
	/** Where their rows are, when they're all on one side of the view. */
	const direction = $derived.by(() => {
		const sides = new Set(away.map((item) => offscreen[item.call.toolCallId]));
		return sides.size === 1 ? [...sides][0] : null;
	});
	const folds = $derived(away.length > MAX_ROWS + 1);
	const shown = $derived(folds && !showAll ? away.slice(0, MAX_ROWS) : away);
	const overflow = $derived(folds ? away.slice(MAX_ROWS) : []);

	// Native subagents report progress only when asked: follow the ones still at work.
	const followed = $derived(
		calls
			.filter((call) => call.native && call.active)
			.map((call) => call.toolCallId)
			.join(' ')
	);
	$effect(() => {
		const ids = followed ? followed.split(' ') : [];
		const stops = ids.map((id) => followSubagent(conversationId, id));
		return () => stops.forEach((stop) => stop());
	});

	/** Where each subagent sits relative to what's on screen (absent: in view). */
	let offscreen = $state<Record<string, 'above' | 'below'>>({});
	const workingIds = $derived(
		working.map((item) => `${item.call.toolCallId}:${item.call.messageId}`).join(' ')
	);
	$effect(() => {
		const root = scrollEl;
		const ids = workingIds ? workingIds.split(' ') : [];
		if (!root || ids.length === 0) return;
		let frame = 0;
		const check = () => {
			frame = 0;
			const box = root.getBoundingClientRect();
			const next: Record<string, 'above' | 'below'> = {};
			for (const entry of ids) {
				const [id, messageId] = entry.split(':');
				const r = subagentAnchor(root, id, messageId)?.getBoundingClientRect();
				if (!r || r.height === 0) continue;
				if (r.bottom < box.top) next[id] = 'above';
				else if (r.top > box.bottom) next[id] = 'below';
			}
			offscreen = next;
		};
		const schedule = () => {
			if (!frame) frame = requestAnimationFrame(check);
		};
		root.addEventListener('scroll', schedule, { passive: true });
		// Rows also appear, fold away and grow while the reply streams.
		const timer = setInterval(schedule, 1000);
		check();
		return () => {
			root.removeEventListener('scroll', schedule);
			clearInterval(timer);
			cancelAnimationFrame(frame);
		};
	});

	/** "Step 3" from "Step 3 · Fetched: …"; the detail is in the tooltip, never cut mid-word. */
	function step(view: SubagentView): string | null {
		return view.activity ? (/^Step \d+/.exec(view.activity)?.[0] ?? null) : null;
	}

	function elapsed(view: SubagentView): string | null {
		return view.startedAt === null ? null : formatElapsed(Math.max(0, now() - view.startedAt));
	}

	/** The pill's list: while the pointer rests on it (after a short delay), or focus is inside. */
	let peeking = $state(false);
	let focusInside = $state(false);
	const listShown = $derived(peeking || focusInside);
	let peekTimer: ReturnType<typeof setTimeout> | undefined;
	function peek(on: boolean) {
		clearTimeout(peekTimer);
		peekTimer = setTimeout(() => (peeking = on), on ? 120 : 200);
	}

	async function jump(call: SubagentCall) {
		peeking = false;
		if (!scrollEl) return;
		onjump?.();
		await jumpToSubagent(scrollEl, call.toolCallId, call.messageId);
	}

	let root = $state<HTMLElement | null>(null);

	const reduceMotion =
		typeof window !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
	const enter = { duration: reduceMotion ? 0 : 180, x: 8 };

	function label(view: SubagentView): string {
		const time = elapsed(view);
		return `${view.title}: ${view.starting ? 'starting' : `working${time ? ` for ${time}` : ''}`}. Show it in the chat`;
	}
	const listId = $props.id();

	/** A list that scrolls fades its cut-off end, so it reads as more rather than clipped. */
	function overflowFade(list: HTMLElement) {
		const update = () =>
			list.classList.toggle(
				'mask-b-from-[calc(100%-2.5rem)]',
				list.scrollHeight - list.scrollTop - list.clientHeight > 2
			);
		const observer = new ResizeObserver(update);
		observer.observe(list);
		list.addEventListener('scroll', update, { passive: true });
		update();
		return () => {
			observer.disconnect();
			list.removeEventListener('scroll', update);
		};
	}
</script>

{#snippet status(view: SubagentView)}
	<!-- Working: the timeline row's own spinner. Still handing off: a dashed ring. -->
	{#if view.starting}
		<CircleDashedIcon
			class="mt-[3px] size-3.5 shrink-0 animate-[spin_4s_linear_infinite] text-info/80 motion-reduce:animate-none"
			aria-hidden="true"
		/>
	{:else}
		<Loader2Icon
			class="mt-[3px] size-3.5 shrink-0 animate-spin text-info motion-reduce:animate-none"
			strokeWidth={2.5}
			aria-hidden="true"
		/>
	{/if}
{/snippet}

{#snippet row(call: SubagentCall, view: SubagentView, highlighted: boolean, focusable: boolean)}
	{@const time = elapsed(view)}
	<button
		type="button"
		tabindex={focusable ? 0 : -1}
		class={cn(
			'group/row flex w-full min-w-0 items-start gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-accent/70 focus-visible:bg-accent/70 focus-visible:outline-none',
			highlighted && 'bg-accent/70'
		)}
		title={view.activity ? `${view.title}\n${view.activity}` : view.title}
		aria-label={label(view)}
		onclick={() => void jump(call)}
	>
		{@render status(view)}
		<span class="flex min-w-0 flex-1 flex-col">
			<span class="line-clamp-2 text-[13px] leading-5 break-words text-foreground"
				>{view.title}</span
			>
			<span class="truncate text-xs leading-4 text-muted-foreground tabular-nums">
				{view.starting
					? 'Starting'
					: (time ?? 'Working')}{#if !view.starting && step(view)}{` · ${step(view)}`}{/if}
			</span>
		</span>
		<!-- On hover or focus: where clicking takes you. -->
		{#if offscreen[call.toolCallId]}
			<span
				class="mt-[3px] shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover/row:opacity-100 group-focus-visible/row:opacity-100"
				aria-hidden="true"
			>
				{#if offscreen[call.toolCallId] === 'above'}<ArrowUpIcon
						class="size-3.5"
					/>{:else}<ArrowDownIcon class="size-3.5" />{/if}
			</span>
		{/if}
	</button>
{/snippet}

{#snippet heading()}
	<p class="mb-0.5 px-2 pt-1.5 pb-1.5 text-xs text-muted-foreground">
		{away.length}
		{away.length === 1 ? 'subagent' : 'subagents'} working {direction ?? 'out of view'}
	</p>
{/snippet}

{#if away.length > 0}
	<div
		bind:this={root}
		role="group"
		aria-label={`${away.length} ${away.length === 1 ? 'subagent' : 'subagents'} working out of view`}
		class={cn('flex-col items-start', className)}
		transition:fade={{ duration: reduceMotion ? 0 : 150 }}
	>
		<!-- Where the gutter has room: a small card listing them. -->
		<div
			class="hidden w-[clamp(12rem,calc(50cqw-25rem),18rem)] flex-col rounded-xl border bg-muted/50 p-1 shadow-xs backdrop-blur-sm @min-[76rem]/chat:flex dark:border-foreground/12 dark:bg-muted/70"
		>
			{@render heading()}
			<div {@attach overflowFade} class="flex max-h-[min(26rem,60vh)] flex-col overflow-y-auto">
				{#each shown as { call, view } (call.toolCallId)}
					<div transition:fly={enter}>
						{@render row(call, view, false, true)}
					</div>
				{/each}
			</div>
			{#if overflow.length > 0}
				<button
					type="button"
					class="rounded-lg px-2 py-1.5 text-left text-xs text-muted-foreground transition-colors hover:bg-accent/70 hover:text-foreground focus-visible:bg-accent/70 focus-visible:outline-none"
					aria-expanded={showAll}
					onclick={() => (showAll = !showAll)}
				>
					<span class="flex items-center gap-1">
						{showAll ? 'Show fewer' : `+${overflow.length} more`}
						<ChevronDownIcon
							class={cn('size-3 transition-transform', showAll && 'rotate-180')}
							aria-hidden="true"
						/>
					</span>
				</button>
			{/if}
		</div>

		<!-- Narrower: one small pill; hovering or focusing it lists them. -->
		<div
			class="relative @min-[76rem]/chat:hidden"
			role="presentation"
			onpointerenter={() => peek(true)}
			onpointerleave={() => peek(false)}
			onfocusin={() => (focusInside = true)}
			onfocusout={(e) => {
				if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node))
					focusInside = false;
			}}
		>
			<button
				type="button"
				class="flex h-7 items-center gap-1.5 rounded-full border bg-muted/60 pr-2.5 pl-2 text-xs whitespace-nowrap text-foreground/90 shadow-xs backdrop-blur-sm transition-colors hover:bg-accent focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-none"
				aria-label={`${away.length} ${away.length === 1 ? 'subagent' : 'subagents'} working out of view, show them`}
				aria-controls={listShown ? listId : undefined}
				aria-expanded={listShown}
			>
				<Loader2Icon
					class="size-3.5 animate-spin text-info motion-reduce:animate-none"
					strokeWidth={2.5}
					aria-hidden="true"
				/>
				<span class="tabular-nums">{away.length}</span>
				<span class="hidden @min-[66rem]/chat:inline">working</span>
				{#if direction === 'above'}
					<ArrowUpIcon
						class="hidden size-3 text-muted-foreground @min-[66rem]/chat:block"
						aria-hidden="true"
					/>
				{:else if direction === 'below'}
					<ArrowDownIcon
						class="hidden size-3 text-muted-foreground @min-[66rem]/chat:block"
						aria-hidden="true"
					/>
				{/if}
			</button>
			{#if listShown}
				<div
					id={listId}
					class="absolute top-full right-0 z-20 mt-2 w-72 rounded-xl border bg-popover p-1 text-popover-foreground shadow-[0_8px_24px_rgb(0_0_0/0.18)] dark:border-foreground/20 dark:shadow-[0_8px_24px_rgb(0_0_0/0.5)]"
					transition:fade={{ duration: reduceMotion ? 0 : 100 }}
				>
					{@render heading()}
					<div {@attach overflowFade} class="flex max-h-[min(22rem,60vh)] flex-col overflow-y-auto">
						{#each away as { call, view } (call.toolCallId)}
							{@render row(call, view, false, true)}
						{/each}
					</div>
				</div>
			{/if}
		</div>
	</div>
{/if}
