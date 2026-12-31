<script lang="ts">
	// A reply's steps, and any notes between them, in one row above its answer. Opened, it
	// reads top to bottom: each note with the steps it led to right below.
	import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
	import LayersIcon from '@lucide/svelte/icons/layers';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import { Markdown } from '$lib/components/ai/markdown/index.js';
	import { formatElapsed } from '$lib/formats.js';
	import { getToolImageSource } from '$lib/components/ai/tool-call-card/tool-output-context.js';
	import { cn } from '$lib/utils.js';
	import ActivityGroup from './ActivityGroup.svelte';
	import LiveElapsed from './LiveElapsed.svelte';
	import Reveal from './Reveal.svelte';
	import SubagentImages from './SubagentImages.svelte';
	import { viewedImages } from './viewed-images.js';
	import { logEntries, logTiming } from './run-log.js';
	import { summarizeActivity, type IndexedPart, type PartLike } from './timeline.js';

	let {
		items,
		active = false,
		replyMs = null
	}: {
		items: IndexedPart<PartLike>[];
		/** The reply is still being written: the row counts up and what follows is the newest note. */
		active?: boolean;
		/** How long the whole reply took, for steps that don't record their own times. */
		replyMs?: number | null;
	} = $props();

	let open = $state(false);
	const imageSource = getToolImageSource();

	const activity = $derived(items.filter(({ part }) => part.type !== 'text'));
	const summary = $derived(summarizeActivity(activity));
	const entries = $derived(logEntries(items));
	const images = $derived(viewedImages(activity, imageSource));
	const timing = $derived(logTiming(items));
	const durationMs = $derived(timing.durationMs ?? replyMs);

	const callIds = $derived(
		activity
			.map(({ part }) => (part as { toolCallId?: unknown }).toolCallId)
			.filter((id): id is string => typeof id === 'string')
			.join(' ')
	);
	/** What a live run has behind it: its notes or, when it wrote none, its steps. */
	const progress = $derived(
		entries.some((e) => e.note)
			? `${entries.length} earlier ${entries.length === 1 ? 'update' : 'updates'}`
			: summary.title
	);
</script>

<!-- The calls folded in here, so the chat's subagent panel can open the log to reach one. -->
<div class="-mx-2 w-[calc(100%+1rem)]" data-tool-call-ids={callIds}>
	<button
		type="button"
		class={cn(
			'flex w-full min-w-0 items-center gap-2.5 rounded-md px-2 py-1 text-left text-sm transition-colors hover:bg-accent/60 hover:text-foreground focus-visible:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none pointer-coarse:py-2.5',
			'text-foreground/80',
			// In reach to fold a long log again; below the pane's top fade.
			open &&
				'sticky top-(--scroll-fade,0px) z-[1] rounded-none border-b bg-background hover:bg-accent'
		)}
		aria-expanded={open}
		onclick={() => (open = !open)}
	>
		<span class="flex size-5 shrink-0 items-center justify-center">
			<LayersIcon class="size-3.5" aria-hidden="true" />
		</span>
		{#if active}
			<span class="shrink-0 font-medium">
				{#if timing.startedAt !== null}
					Working<span class="max-sm:hidden">&nbsp;for</span>
					<LiveElapsed since={timing.startedAt} />
				{:else}
					Working
				{/if}
			</span>
			<span class="min-w-0 truncate text-[13px] text-muted-foreground">
				<span aria-hidden="true" class="mr-1.5">·</span>{progress}
			</span>
		{:else if durationMs !== null}
			<span class="shrink-0 font-medium">Worked for {formatElapsed(durationMs)}</span>
			<span class="min-w-0 truncate text-xs text-muted-foreground">{summary.title}</span>
		{:else}
			<span class="min-w-0 truncate font-medium">{summary.title}</span>
		{/if}
		<span class="ml-auto flex shrink-0 items-center gap-2.5">
			{#if open && summary.failed > 0}
				<span class="text-xs whitespace-nowrap text-destructive">
					<TriangleAlertIcon
						class="mr-0.5 inline size-3 align-[-1.5px]"
						aria-hidden="true"
					/>{summary.failed}
					failed
				</span>
			{/if}
			<ChevronRightIcon
				aria-hidden="true"
				class={cn(
					'size-3.5 text-muted-foreground transition-transform motion-reduce:transition-none',
					open && 'rotate-90'
				)}
			/>
		</span>
	</button>

	{#if open}
		<ul
			class="mt-2 mb-2 ml-[1.0625rem] flex flex-col gap-4 border-l border-border pr-2 pl-3 sm:pl-4"
		>
			{#each entries as entry (entry.key)}
				<li class="flex flex-col gap-1">
					{#if entry.note}
						<Markdown class="w-full max-w-none text-sm [&_p]:leading-6" content={entry.note} />
					{/if}
					{#if entry.steps.length > 0}
						<ActivityGroup items={entry.steps} {active} flat />
					{/if}
				</li>
			{/each}
		</ul>
	{:else if images.length > 0}
		<!-- What it saw stays in sight while its steps are folded: the latest ones, where the work
		     ended up. Opened, each image is under the step that looked at it instead. -->
		<Reveal {active}>
			<SubagentImages {images} live variant="strip" class="mt-1 mb-2 px-2 sm:pl-[2.375rem]" />
		</Reveal>
	{/if}
</div>
