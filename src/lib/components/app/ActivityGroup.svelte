<script lang="ts">
	import { Markdown } from '$lib/components/ai/markdown/index.js';
	import { ToolCallCard } from '$lib/components/ai/tool-call-card/index.js';
	import { cn } from '$lib/utils.js';
	import BrainIcon from '@lucide/svelte/icons/brain';
	import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
	import LayersIcon from '@lucide/svelte/icons/layers';
	import Loader2Icon from '@lucide/svelte/icons/loader-2';
	import { SvelteMap } from 'svelte/reactivity';
	import { formatElapsed } from '$lib/formats.js';
	import { getToolImageSource } from '$lib/components/ai/tool-call-card/tool-output-context.js';
	import { basename, viewedImagePath } from '$lib/tool-meta.js';
	import type { SubagentImage } from '$lib/subagent-tool.js';
	import SubagentImages from './SubagentImages.svelte';
	import LiveElapsed from './LiveElapsed.svelte';
	import {
		previewActivity,
		reasoningTiming,
		summarizeActivity,
		toolName,
		type IndexedPart,
		type PartLike
	} from './timeline.js';

	type Part = PartLike & { text?: string };

	let {
		items,
		live = false,
		active = false
	}: {
		items: IndexedPart<Part>[];
		/** This block is the one currently being generated. */
		live?: boolean;
		/** The message this block belongs to is still being generated. */
		active?: boolean;
	} = $props();

	/** While live only running subagents and the latest steps are shown; the rest is one click away. */
	const LIVE_TAIL = 6;

	let userOpen = $state<boolean | null>(null);
	let showAll = $state(false);
	const openReasoning = $state<Record<number, boolean>>({});

	const summary = $derived(summarizeActivity(items));
	const callIds = $derived(
		items
			.map((item) => (item.part as { toolCallId?: unknown }).toolCallId)
			.filter((id): id is string => typeof id === 'string')
			.join(' ')
	);
	const imageSource = getToolImageSource();
	/** The images these steps opened, where the page can show them. */
	const images = $derived.by((): SubagentImage[] => {
		if (!imageSource) return [];
		return items.flatMap(({ part }) => {
			const id = (part as { toolCallId?: string }).toolCallId;
			if (!id || part.state !== 'output-available') return [];
			const path = viewedImagePath(toolName(part), part.input);
			const source = path && imageSource(id);
			return source ? [{ id, name: basename(path), at: null, ...source }] : [];
		});
	});
	const expanded = $derived(userOpen ?? live);
	/** Short runs read better as plain rows than behind a summary header. */
	const inline = $derived(summary.steps <= 2 && items.length <= 3);
	const { visible, hiddenCount, gapAt } = $derived(
		previewActivity(items, live && !showAll && userOpen === null ? LIVE_TAIL : Infinity)
	);

	// A live thought without a recorded start is timed from when it first appeared.
	const firstSeen = new SvelteMap<number, number>();
	$effect(() => {
		const last = items[items.length - 1];
		if (live && last?.part.type === 'reasoning' && !firstSeen.has(last.index)) {
			firstSeen.set(last.index, Date.now());
		}
	});

	function thinkingSince(item: IndexedPart<Part>): number | null {
		return reasoningTiming(item.part).startedAt ?? firstSeen.get(item.index) ?? null;
	}

	/** "Thought for 12s" when both ends are known, else just "Thought". */
	function thoughtLabel(item: IndexedPart<Part>): string {
		const { startedAt, completedAt } = reasoningTiming(item.part);
		if (startedAt === null || completedAt === null || completedAt < startedAt) return 'Thought';
		return `Thought for ${formatElapsed(Math.max(1000, completedAt - startedAt))}`;
	}
</script>

{#snippet step(item: IndexedPart<Part>, isLast: boolean)}
	{#if item.part.type === 'reasoning'}
		{@const open = openReasoning[item.index] ?? false}
		{@const thinking = live && isLast}
		<div class="w-full min-w-0 text-sm">
			<button
				type="button"
				class="group/tool flex w-full items-center gap-2.5 rounded-md px-2 py-1 text-left text-foreground/80 transition-colors hover:bg-accent/60 hover:text-foreground focus-visible:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none pointer-coarse:py-2"
				aria-expanded={open}
				onclick={() => (openReasoning[item.index] = !open)}
			>
				<span class="flex size-5 shrink-0 items-center justify-center">
					<BrainIcon class="size-3.5" />
				</span>
				{#if thinking}
					{@const since = thinkingSince(item)}
					<!-- Matches ThinkingIndicator, which this row replaces, so the handoff doesn't jump. -->
					<span class="shrink-0">
						<span class="text-shimmer font-medium">Thinking</span>
						{#if since !== null}<LiveElapsed
								{since}
								class="ml-2.5 text-xs text-muted-foreground"
							/>{/if}
					</span>
				{:else}
					<span class="shrink-0 font-medium">{thoughtLabel(item)}</span>
				{/if}
				{#if !open}
					<span class="min-w-0 truncate text-xs text-muted-foreground">
						{item.part.text?.replace(/\s+/g, ' ').trim()}
					</span>
				{/if}
				<ChevronRightIcon
					aria-hidden="true"
					class={cn(
						'ml-auto size-3.5 shrink-0 opacity-50 transition group-hover/tool:opacity-100 group-focus-visible/tool:opacity-100',
						open && 'rotate-90 opacity-100'
					)}
				/>
			</button>
			{#if open}
				<div class="reasoning-body mt-1 mb-2 ml-1 sm:ml-9">
					<Markdown
						class="w-full max-w-none text-sm text-muted-foreground"
						content={item.part.text ?? ''}
					/>
				</div>
			{/if}
		</div>
	{:else}
		<ToolCallCard part={item.part as never} {active} />
	{/if}
{/snippet}

{#if inline}
	<div class="-mx-2 flex w-[calc(100%+1rem)] flex-col">
		{#each items as item, i (item.index)}
			{@render step(item, i === items.length - 1)}
		{/each}
	</div>
{:else}
	<!-- The calls folded in here, so the chat's subagent panel can open the group to reach one. -->
	<div class="-mx-2 w-[calc(100%+1rem)]" data-tool-call-ids={callIds}>
		<button
			type="button"
			class="group/head flex w-full min-w-0 items-center gap-2.5 rounded-md px-2 py-1 text-left text-sm text-foreground/80 transition-colors hover:bg-accent/60 hover:text-foreground focus-visible:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none max-sm:items-start pointer-coarse:py-2"
			aria-expanded={expanded}
			aria-label={`${summary.title}, ${summary.steps} ${summary.steps === 1 ? 'step' : 'steps'}${summary.failed > 0 ? `, ${summary.failed} failed` : ''}`}
			onclick={() => (userOpen = !expanded)}
		>
			<!-- Phones: icon and chevron sit on the title's first line when it wraps. -->
			<span class="flex size-5 shrink-0 items-center justify-center">
				{#if live}
					<Loader2Icon class="size-3.5 animate-spin" />
				{:else}
					<!-- Same shape as a tool row: what it is up front, the disclosure chevron at the end. -->
					<LayersIcon class="size-3.5" />
				{/if}
			</span>
			<!-- Phones: the title gets two lines, with the count and pill underneath. From sm it is one
			     row: the title truncates so the step count and pill stay visible. -->
			<span class="flex min-w-0 flex-1 gap-x-2.5 gap-y-0.5 max-sm:flex-col sm:items-center">
				<span class="min-w-0 font-medium max-sm:line-clamp-2 sm:truncate">{summary.title}</span>
				<span class="flex shrink-0 items-center gap-2 sm:contents">
					<span class="shrink-0 text-xs whitespace-nowrap text-muted-foreground/70 tabular-nums">
						<span aria-hidden="true" class="max-sm:hidden">·</span>
						{summary.steps}
						{summary.steps === 1 ? 'step' : 'steps'}
					</span>
					{#if summary.failed > 0}
						<!-- From sm it right-aligns, next to the chevron like a tool row's status. -->
						<span
							class="shrink-0 rounded-full bg-destructive/10 px-1.5 py-px text-[11px] font-medium whitespace-nowrap text-destructive sm:ml-auto"
						>
							{summary.failed} failed
						</span>
					{/if}
				</span>
			</span>
			<ChevronRightIcon
				class={cn(
					'size-3.5 shrink-0 text-muted-foreground transition-transform max-sm:mt-[3px]',
					expanded && 'rotate-90'
				)}
			/>
		</button>
		{#if expanded}
			<div class="mt-0.5 ml-[1.0625rem] flex flex-col border-l border-border pl-1 sm:pl-2">
				{#each visible as item, i (item.index)}
					{#if hiddenCount > 0 && i === gapAt}
						<button
							type="button"
							data-show-earlier
							class="self-start rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-accent/60 hover:text-foreground focus-visible:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
							onclick={() => (showAll = true)}
						>
							Show {hiddenCount} earlier {hiddenCount === 1 ? 'step' : 'steps'}
						</button>
					{/if}
					{@render step(item, i === visible.length - 1)}
				{/each}
			</div>
		{/if}
	</div>
{/if}
<!-- Under the steps, folded or not: what it saw is the quickest way to follow along. -->
{#if images.length > 0}
	<SubagentImages {images} {live} variant="strip" class="mt-1 mb-2 ml-1 sm:ml-7" />
{/if}
