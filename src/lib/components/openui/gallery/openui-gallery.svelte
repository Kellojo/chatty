<script lang="ts">
	import { onMount, setContext, tick, type Snippet } from 'svelte';
	import { toast } from 'svelte-sonner';
	import SearchIcon from '@lucide/svelte/icons/search';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
	import CheckIcon from '@lucide/svelte/icons/check';
	import CopyIcon from '@lucide/svelte/icons/copy';
	import { resolve } from '$app/paths';
	import { skillPath } from '$lib/skill-labels.js';
	import { Input } from '$lib/components/ui/input/index.js';
	import GalleryExample from './gallery-example.svelte';
	import { OPENUI_SKILL_NAME, OPENUI_TOOL_GATED, openuiLibrary } from '$lib/openui/library.js';
	import {
		COMPOSITION_EXAMPLES,
		GALLERY_FUNCTION_GROUPS,
		GALLERY_GROUPS,
		GALLERY_TOOL_SCOPE,
		evaluateExpression,
		formatValue,
		signatureSegments,
		type GalleryReach,
		type GalleryComponent
	} from '$lib/openui/gallery.js';
	import {
		OURS_ONLY_COMPONENTS,
		OURS_ONLY_FUNCTIONS,
		REFERENCE_COMPONENTS,
		REFERENCE_FUNCTION_COUNT,
		type ReferenceEntry,
		type ReferenceStatus
	} from '$lib/openui/examples/reference.js';
	import { setToolResultsContext } from '$lib/openui/tool-results.js';
	import { indexSources } from '$lib/source-cards.js';

	/**
	 * Every OpenUI component, function and widget with live examples
	 * (`/settings/interactive-ui`): what the assistant can put in a reply and
	 * how to ask for it. Groups start collapsed and open on click, on a link to
	 * something inside them, or while filtering. The widgets' `@Tool`
	 * references read the gallery's fake tool calls, as a reply's would read
	 * its own; Links cites their pages.
	 */
	setToolResultsContext({ scope: GALLERY_TOOL_SCOPE, streaming: false });
	setContext('sources', { current: indexSources([GALLERY_TOOL_SCOPE]) });

	/**
	 * Which part of the library to show: everything, what the prompt teaches,
	 * the skill's, or the widgets offered next to their tools.
	 */
	type Show = 'all' | 'core' | 'extra' | 'tools';
	let show = $state<Show>('all');
	let query = $state('');
	const needle = $derived(query.trim().toLowerCase());
	const matches = (...texts: string[]) =>
		!needle || texts.some((n) => n.toLowerCase().includes(needle));
	/** Built-in functions count as core here: they're part of the language the prompt teaches. */
	function shown(reach: GalleryReach | undefined, gated: boolean) {
		if (show === 'all') return true;
		if (show === 'tools') return gated;
		return show === 'extra' ? reach === 'extra' : reach !== 'extra';
	}
	const filtering = $derived(needle !== '' || show !== 'all');

	const groups = $derived(
		GALLERY_GROUPS.map((g) => ({
			...g,
			components: g.components.filter(
				(c) =>
					shown(c.reach, c.gated) &&
					matches(c.name, c.summary, c.description, g.name, ...c.examples.map((e) => e.name))
			),
			more: show === 'all' ? g.more.filter((e) => matches(e.name, g.name)) : []
		})).filter((g) => g.components.length > 0 || g.more.length > 0)
	);
	const functionGroups = $derived(
		GALLERY_FUNCTION_GROUPS.map((g) => ({
			...g,
			functions: g.functions.filter(
				(f) => shown(f.reach, f.name === 'Tool') && matches(f.name, f.description, g.name)
			)
		})).filter((g) => g.functions.length > 0)
	);
	const functionCount = $derived(functionGroups.reduce((n, g) => n + g.functions.length, 0));
	const compositions = $derived(
		show === 'all' ? COMPOSITION_EXAMPLES.filter((e) => matches(e.name, e.group)) : []
	);
	const shownCount = $derived(groups.reduce((n, g) => n + g.components.length, 0) + functionCount);

	function clearFilters() {
		query = '';
		show = 'all';
	}

	/**
	 * `?all` renders every example for a screenshot of the whole page: the app
	 * shell then grows with the gallery instead of scrolling it in a panel,
	 * where anything below the fold would be cut from a capture.
	 */
	let all = $state(false);

	/** Sections the user opened (or closed); filtering and `?all` open every one. */
	let opened = $state<Record<string, boolean>>({});
	const isOpen = (id: string) => all || filtering || !!opened[id];

	/** Opens the section holding the link's target, then brings the target into view. */
	async function revealHash() {
		const id = decodeURIComponent(location.hash.slice(1));
		const target = id ? document.getElementById(id) : null;
		const section = target?.closest<HTMLElement>('[data-gallery-section]');
		if (!target || !section?.dataset.gallerySection) return;
		if (!isOpen(section.dataset.gallerySection)) {
			opened[section.dataset.gallerySection] = true;
			await tick();
			target.scrollIntoView({ block: 'start' });
		}
	}

	onMount(() => {
		all = new URLSearchParams(location.search).has('all');
		void revealHash();
		const onHash = () => void revealHash();
		window.addEventListener('hashchange', onHash);
		return () => window.removeEventListener('hashchange', onHash);
	});

	let copiedAsk = $state<string | null>(null);
	let copiedTimer: ReturnType<typeof setTimeout> | undefined;
	async function copyAsk(text: string) {
		try {
			await navigator.clipboard.writeText(text);
			copiedAsk = text;
			clearTimeout(copiedTimer);
			copiedTimer = setTimeout(() => (copiedAsk = null), 1500);
			toast.success('Prompt copied. Paste it into a chat to try it.');
		} catch {
			toast.error('Couldn’t copy to the clipboard');
		}
	}

	const allFunctions = GALLERY_FUNCTION_GROUPS.flatMap((g) => g.functions);
	const allComponents = GALLERY_GROUPS.flatMap((g) => g.components);
	const missing = allComponents.filter((c) => c.examples.length === 0 && c.usedIn.length === 0);
	const covered = REFERENCE_COMPONENTS.filter((r) =>
		Object.hasOwn(openuiLibrary.components, r.name)
	);
	const adaptedCount = REFERENCE_COMPONENTS.filter((r) => r.status === 'adapted').length;

	const coreCount = allComponents.filter((c) => c.reach === 'core').length;
	const extraCount = allComponents.filter((c) => c.reach === 'extra').length;

	const SHOW_OPTIONS: { value: Show; label: string; count: number }[] = [
		{ value: 'all', label: 'All', count: allComponents.length },
		{ value: 'core', label: 'Always known', count: coreCount },
		{ value: 'extra', label: 'Extras', count: extraCount },
		{ value: 'tools', label: 'With tools', count: OPENUI_TOOL_GATED.size }
	];

	/** Arrow keys move the choice, as in any radio group; only the checked one is tabbable. */
	function onShowKey(event: KeyboardEvent) {
		const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
		if (!step) return;
		event.preventDefault();
		const i = SHOW_OPTIONS.findIndex((o) => o.value === show);
		show = SHOW_OPTIONS[(i + step + SHOW_OPTIONS.length) % SHOW_OPTIONS.length].value;
		const group = event.currentTarget as HTMLElement;
		void tick().then(() => group.querySelector<HTMLElement>('[aria-checked="true"]')?.focus());
	}

	// Evaluated in the browser only: Random, Now and friends would differ from the server's render.
	let results = $state<Record<string, { value: string; error: string | null }>>({});
	onMount(() => {
		const out: typeof results = {};
		for (const f of allFunctions) {
			if (!f.example) continue;
			const { value, error } = evaluateExpression(f.example);
			out[f.name] = { value: error ? '' : formatValue(value), error };
		}
		results = out;
	});

	const STATUS: Record<ReferenceStatus, { label: string; class: string }> = {
		built: { label: 'Built', class: 'bg-success/10 text-success-foreground' },
		adapted: { label: 'Adapted', class: 'bg-warning/10 text-warning-foreground' },
		ours: { label: 'Ours only', class: 'bg-info/10 text-info-foreground' }
	};

	const REACH: Record<GalleryReach, { label: string; title: string; class: string }> = {
		core: {
			label: 'Always known',
			title: 'In every chat’s system prompt',
			class: 'border-primary/30 text-foreground'
		},
		extra: {
			label: 'Extras skill',
			title: `The assistant loads the ${OPENUI_SKILL_NAME} skill when a reply needs it`,
			class: 'border-border text-muted-foreground'
		},
		unlisted: {
			label: 'Built in',
			title: 'Part of the language: works in any program, though the assistant isn’t told about it',
			class: 'border-dashed border-border text-muted-foreground'
		}
	};

	/** Component names a closed group lists in its header before "+N more". */
	const PREVIEW_NAMES = 6;

	const LEGEND: { show: Show; label: string; count: number; text: string }[] = [
		{
			show: 'core',
			label: 'Always known',
			count: coreCount,
			text: 'In every chat: layout, text, charts, maps, inputs and buttons.'
		},
		{
			show: 'extra',
			label: 'Extras skill',
			count: extraCount,
			text: 'Drawings, games, forms, timers and more, loaded when a reply needs them.'
		},
		{
			show: 'tools',
			label: 'With its tools',
			count: OPENUI_TOOL_GATED.size,
			text: 'Widgets for tool results (weather, tasks, recipes…), offered when the chat has those tools.'
		}
	];
</script>

<div
	class="flex flex-col gap-4 md:gap-5"
	data-openui-gallery
	data-gallery-all={all ? '' : undefined}
>
	<!-- What the badges mean; each card filters the page to its kind -->
	<div class="grid gap-2 sm:grid-cols-3 sm:gap-3" data-gallery-legend>
		{#each LEGEND as card (card.show)}
			<button
				type="button"
				class="flex flex-col gap-1 rounded-xl border bg-card px-4 py-3 text-left transition-colors hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none aria-pressed:border-primary/50 aria-pressed:bg-accent/40"
				aria-pressed={show === card.show}
				onclick={() => (show = show === card.show ? 'all' : card.show)}
			>
				<span class="flex w-full items-center justify-between gap-2">
					<span class="text-sm font-medium">{card.label}</span>
					<span class="text-xl font-semibold tabular-nums">{card.count}</span>
				</span>
				<span class="hidden text-xs text-pretty text-muted-foreground sm:block">{card.text}</span>
				<span class="mt-auto pt-1 text-xs font-medium text-foreground/80">
					{show === card.show ? 'Showing only these · Show all' : 'Show only these →'}
				</span>
			</button>
		{/each}
	</div>
	<p class="-mt-1 text-xs text-muted-foreground">
		The extras come from the <a
			href={resolve(skillPath({ name: OPENUI_SKILL_NAME, scope: 'shared' }))}
			class="text-foreground underline underline-offset-2 hover:no-underline">{OPENUI_SKILL_NAME}</a
		> skill. With that skill turned off, the assistant only uses the ones it always knows.
	</p>

	<!-- Search and filter, kept in view while scrolling (not in a whole-page capture, where it would cover a slice) -->
	<div
		class="{all
			? ''
			: 'sticky top-0 shadow-[0_6px_12px_-10px_rgb(0_0_0/0.35)]'} z-20 -mx-4 flex flex-col gap-2 border-b bg-background px-4 py-2 sm:flex-row sm:items-center md:-mx-1 md:px-1"
	>
		<div class="relative min-w-0 flex-1">
			<SearchIcon
				class="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
				aria-hidden="true"
			/>
			<Input
				type="search"
				bind:value={query}
				placeholder="Search {allComponents.length} components, {allFunctions.length} functions…"
				aria-label="Search components, functions and examples"
				class="h-9 pl-9"
			/>
		</div>
		<div
			class="flex shrink-0 rounded-lg border bg-muted/40 p-0.5"
			role="radiogroup"
			aria-label="Show"
			tabindex="-1"
			onkeydown={onShowKey}
		>
			{#each SHOW_OPTIONS as option (option.value)}
				<button
					type="button"
					role="radio"
					aria-checked={show === option.value}
					tabindex={show === option.value ? 0 : -1}
					class="flex flex-1 items-center justify-center gap-1.5 rounded-md px-2.5 py-1 text-xs whitespace-nowrap text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none aria-checked:bg-background aria-checked:text-foreground aria-checked:shadow-sm"
					onclick={() => (show = option.value)}
				>
					{option.label}
					<span class="tabular-nums opacity-60">{option.count}</span>
				</button>
			{/each}
		</div>
	</div>

	{#if filtering}
		<p class="-mt-1 flex items-center gap-2 text-xs text-muted-foreground" aria-live="polite">
			{#if shownCount === 0 && compositions.length === 0}
				Nothing matches{needle ? ` “${query.trim()}”` : ''}.
			{:else}
				{shownCount} match{shownCount === 1 ? '' : 'es'}{compositions.length
					? `, ${compositions.length} composition${compositions.length === 1 ? '' : 's'}`
					: ''}
			{/if}
			<button
				type="button"
				class="text-foreground underline underline-offset-2 hover:no-underline"
				onclick={clearFilters}>Clear</button
			>
		</p>
	{/if}

	<!-- Components by group -->
	{#each groups as group (group.id)}
		{#snippet groupSummary()}
			{@const names = group.components.map((c) => c.name)}
			<span class="font-mono text-xs text-pretty text-muted-foreground" class:hidden={filtering}>
				{names.slice(0, PREVIEW_NAMES).join(' · ')}{#if names.length > PREVIEW_NAMES}<span
						class="font-sans"
					>
						+{names.length - PREVIEW_NAMES} more</span
					>{/if}
			</span>
		{/snippet}
		{#snippet groupBody()}
			{#if group.asks.length && !filtering}
				<div class="flex flex-wrap items-center gap-1.5 px-3 pb-2" data-gallery-asks>
					<span class="text-xs text-muted-foreground">Try asking (click to copy):</span>
					{#each group.asks as ask (ask)}
						<button
							type="button"
							class="flex items-center gap-1.5 rounded-full border bg-muted/40 px-2.5 py-1 text-xs text-foreground transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
							title="Copy this prompt to paste into a chat"
							aria-label="Copy prompt: {ask}"
							onclick={() => copyAsk(ask)}
						>
							{#if copiedAsk === ask}
								<CheckIcon class="size-3 text-success-foreground" aria-hidden="true" />
							{:else}
								<CopyIcon class="size-3 text-muted-foreground" aria-hidden="true" />
							{/if}
							{ask}
						</button>
					{/each}
				</div>
			{/if}
			<div class="flex flex-col">
				{#each group.components as component (component.name)}
					{@render componentBlock(component)}
				{/each}
				{#if group.more.length}
					<div
						class="flex flex-col gap-3 border-t border-border/60 pt-5"
						data-gallery-block="more-{group.id}"
					>
						<h4 class="text-sm font-medium">More {group.name.toLowerCase()} examples</h4>
						{#each group.more as example (example.id)}
							<GalleryExample {example} />
						{/each}
					</div>
				{/if}
			</div>
		{/snippet}
		{@render section(
			group.id,
			group.name,
			`${group.components.length} component${group.components.length === 1 ? '' : 's'}`,
			groupSummary,
			groupBody
		)}
	{/each}

	<!-- Functions -->
	{#if functionGroups.length}
		{#snippet functionsSummary()}
			<span class="text-xs text-muted-foreground">
				Called with @ inside a program, e.g. @Sum, @FormatDate. Each sample runs live.
			</span>
		{/snippet}
		{#snippet functionsBody()}
			<div class="flex flex-col gap-6 px-3">
				{#each functionGroups as group (group.name)}
					<div class="flex flex-col">
						<h4 class="pb-2 text-sm font-medium">{group.name}</h4>
						<ul class="flex flex-col">
							{#each group.functions as fn (fn.name)}
								{@const result = results[fn.name]}
								<li
									id="f-{fn.name}"
									class="flex scroll-mt-20 flex-col gap-1.5 border-t border-border/60 py-3 target:bg-accent/40"
									data-gallery-function={fn.name}
								>
									<div class="flex flex-wrap items-center gap-1.5">
										<code
											class="min-w-0 pl-[2ch] -indent-[2ch] font-mono text-[13px] font-medium wrap-break-word"
											>{@render signature(fn.signature)}</code
										>
										{@render reachBadge(fn.reach)}
									</div>
									{#if fn.description}
										<p class="text-sm text-muted-foreground">{fn.description}</p>
									{/if}
									{#if fn.note}
										<p class="text-xs text-warning-foreground">{fn.note}</p>
									{/if}
									{#if fn.example}
										<div
											class="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1 rounded-lg bg-muted/50 px-3 py-2 font-mono text-xs"
										>
											<code class="min-w-0 break-all text-muted-foreground">{fn.example}</code>
											<span class="text-muted-foreground" aria-hidden="true">→</span>
											{#if !result}
												<span class="text-muted-foreground">…</span>
											{:else if result.error}
												<span class="text-destructive" data-gallery-error>{result.error}</span>
											{:else}
												<code class="min-w-0 break-all text-foreground" data-gallery-result
													>{result.value}</code
												>
											{/if}
										</div>
									{:else}
										{@render noExample()}
									{/if}
								</li>
							{/each}
						</ul>
					</div>
				{/each}
			</div>
		{/snippet}
		{@render section(
			'functions',
			'Functions',
			`${functionCount} function${functionCount === 1 ? '' : 's'}`,
			functionsSummary,
			functionsBody
		)}
	{/if}

	<!-- Compositions -->
	{#if compositions.length}
		{#snippet compositionsSummary()}
			<span class="text-xs text-muted-foreground"
				>Larger programs mixing components, the way a reply might.</span
			>
		{/snippet}
		{#snippet compositionsBody()}
			<div class="flex flex-col gap-4">
				{#each compositions as example (example.id)}
					<GalleryExample {example} />
				{/each}
			</div>
		{/snippet}
		{@render section(
			'compositions',
			'Compositions',
			`${compositions.length} example${compositions.length === 1 ? '' : 's'}`,
			compositionsSummary,
			compositionsBody
		)}
	{/if}

	<!-- Reference comparison: for whoever maintains the library -->
	{#if !filtering}
		{#snippet referenceSummary()}
			<span class="text-xs text-pretty text-muted-foreground">
				For maintainers: how this library compares with @openuidev/intelligent-ui-library ({covered.length}
				of {REFERENCE_COMPONENTS.length} components, {adaptedCount} adapted; all {REFERENCE_FUNCTION_COUNT}
				functions; {OURS_ONLY_COMPONENTS.length + OURS_ONLY_FUNCTIONS.length} of our own).
				{#if missing.length}
					<span class="text-warning-foreground">
						{missing.length} without an example: {missing.map((c) => c.name).join(', ')}.
					</span>
				{/if}
			</span>
		{/snippet}
		{#snippet referenceBody()}
			<div class="-mx-3 -mb-4 sm:-mx-6">
				{@render referenceTable(REFERENCE_COMPONENTS, 'reference-components')}
				<h4 class="px-6 pt-5 pb-1 text-sm font-medium">Ours only</h4>
				{@render referenceTable(
					[...OURS_ONLY_COMPONENTS, ...OURS_ONLY_FUNCTIONS],
					'reference-ours'
				)}
			</div>
		{/snippet}
		{@render section('reference', 'Reference library', '', referenceSummary, referenceBody)}
	{/if}
</div>

<!-- A collapsible card: the header always shows, the body only once opened. -->
{#snippet section(id: string, title: string, count: string, summary: Snippet, body: Snippet)}
	<details
		{id}
		class="group/section scroll-mt-20 rounded-2xl border bg-card"
		open={isOpen(id)}
		ontoggle={(e) => {
			const open = (e.currentTarget as HTMLDetailsElement).open;
			if (open !== isOpen(id)) opened[id] = open;
		}}
		data-gallery-section={id}
	>
		<summary
			class="flex cursor-pointer list-none items-center gap-4 rounded-2xl px-6 py-4 hover:bg-accent/30 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none [&::-webkit-details-marker]:hidden"
		>
			<span class="flex min-w-0 flex-1 flex-col gap-1">
				<span class="flex items-baseline gap-2">
					<h3 class="text-base font-semibold">{title}</h3>
					{#if count}<span class="text-xs text-muted-foreground tabular-nums">{count}</span>{/if}
				</span>
				{@render summary()}
			</span>
			<ChevronDownIcon
				class="size-4 shrink-0 text-muted-foreground transition-transform group-open/section:rotate-180"
				aria-hidden="true"
			/>
		</summary>
		<div class="border-t px-3 pt-4 pb-4 sm:px-6">
			{@render body()}
		</div>
	</details>
{/snippet}

<!-- Wraps between arguments, or inside a long union after a `|`. -->
{#snippet signature(text: string)}
	{#each signatureSegments(text) as segment, i (i)}{segment}<wbr />{/each}
{/snippet}

{#snippet reachBadge(reach: GalleryReach | undefined)}
	{#if reach}
		<span
			class="rounded-full border px-2 py-0.5 text-[11px] font-medium {REACH[reach].class}"
			title={REACH[reach].title}>{REACH[reach].label}</span
		>
	{/if}
{/snippet}

{#snippet noExample()}
	<p
		class="flex items-center gap-1.5 rounded-lg border border-dashed border-warning/40 bg-warning/5 px-3 py-2 text-xs text-warning-foreground"
		data-gallery-missing
	>
		<TriangleAlertIcon class="size-3.5 shrink-0" aria-hidden="true" />
		No example yet
	</p>
{/snippet}

{#snippet componentBlock(component: GalleryComponent)}
	<div
		id="c-{component.name}"
		class="flex scroll-mt-20 flex-col gap-3 border-t border-border/60 py-5 first:border-t-0 first:pt-2"
		data-gallery-component={component.name}
		data-gallery-block={component.name}
	>
		<!-- Inset like the example cards' contents below it. -->
		<div class="flex flex-col gap-1.5 px-3">
			<div class="flex flex-wrap items-center gap-1.5">
				<h4 class="text-sm font-semibold">{component.name}</h4>
				{@render reachBadge(component.reach)}
				{#if component.gated}
					<span
						class="rounded-full border border-dashed px-2 py-0.5 text-[11px] text-muted-foreground"
						title="Only offered when the chat has its tools">With its tools</span
					>
				{/if}
			</div>
			{#if component.summary}
				<p class="text-[13px] text-pretty text-muted-foreground">{component.summary}</p>
			{/if}
			<details class="group/sig text-xs">
				<summary
					class="w-fit cursor-pointer list-none rounded text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none [&::-webkit-details-marker]:hidden"
				>
					<span class="inline-flex items-center gap-0.5">
						Arguments
						<ChevronDownIcon
							class="size-3 transition-transform group-open/sig:rotate-180"
							aria-hidden="true"
						/>
					</span>
				</summary>
				<!-- Wraps between arguments, continuation lines indented under the name. -->
				<code
					class="mt-1.5 block rounded-md bg-muted/50 py-1.5 pr-2.5 pl-[calc(0.625rem+2ch)] -indent-[2ch] font-mono text-xs leading-relaxed wrap-break-word text-muted-foreground"
					data-gallery-signature>{@render signature(component.signature)}</code
				>
				{#if component.description}
					<p class="mt-1.5 text-pretty text-muted-foreground">
						<span class="font-medium text-foreground">Note to the assistant:</span>
						{component.description}
					</p>
				{/if}
			</details>
		</div>
		{#each component.examples as example (example.id)}
			<GalleryExample {example} />
		{:else}
			{#if component.usedIn.length}
				<p class="px-3 text-xs text-muted-foreground">
					Shown in
					{#each component.usedIn as example, i (example.id)}{i > 0 ? ', ' : ''}<a
							href="#{example.id}"
							class="text-foreground underline underline-offset-2 hover:no-underline"
							>{example.name}</a
						>{/each}.
				</p>
			{:else}
				{@render noExample()}
			{/if}
		{/each}
	</div>
{/snippet}

{#snippet referenceTable(entries: ReferenceEntry[], label: string)}
	<div class="overflow-x-auto">
		<table class="w-full text-sm" data-gallery-table={label}>
			<thead>
				<tr class="border-b text-left text-xs text-muted-foreground">
					<th class="py-2 pr-3 pl-6 font-medium">Name</th>
					<th class="hidden px-3 py-2 font-medium sm:table-cell">Group</th>
					<th class="px-3 py-2 font-medium">Status</th>
					<th class="py-2 pr-6 pl-3 font-medium">Note</th>
				</tr>
			</thead>
			<tbody>
				{#each entries as entry (entry.name)}
					{@const href = Object.hasOwn(openuiLibrary.components, entry.name)
						? `#c-${entry.name}`
						: `#f-${entry.name}`}
					<tr class="border-b border-border/60 last:border-b-0" data-reference-row={entry.name}>
						<td class="py-2 pr-3 pl-6 align-top">
							<a {href} class="font-mono text-[13px] hover:underline">{entry.name}</a>
						</td>
						<td class="hidden px-3 py-2 align-top text-muted-foreground sm:table-cell"
							>{entry.group}</td
						>
						<td class="px-3 py-2 align-top">
							<span
								class="rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap {STATUS[
									entry.status
								].class}">{STATUS[entry.status].label}</span
							>
						</td>
						<td class="py-2 pr-6 pl-3 align-top text-xs text-pretty text-muted-foreground"
							>{entry.note ?? ''}</td
						>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
{/snippet}

<style>
	:global(:is(html, body, body *):has([data-gallery-all])) {
		height: auto;
		max-height: none;
		overflow: visible;
	}
	/* The phone layout pins the app shell to the viewport; let it run down the page. */
	:global(.fixed:has([data-gallery-all])) {
		position: absolute;
		bottom: auto;
	}
</style>
