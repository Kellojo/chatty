<script lang="ts">
	import { onMount, setContext } from 'svelte';
	import SearchIcon from '@lucide/svelte/icons/search';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import { Input } from '$lib/components/ui/input/index.js';
	import SettingsSection from '$lib/components/app/settings/SettingsSection.svelte';
	import GalleryExample from './gallery-example.svelte';
	import { openuiLibrary } from '$lib/openui/library.js';
	import {
		COMPONENT_EXAMPLES,
		COMPOSITION_EXAMPLES,
		GALLERY_FUNCTION_GROUPS,
		GALLERY_GROUPS,
		GALLERY_TOOL_SCOPE,
		evaluateExpression,
		formatValue,
		signatureSegments,
		type FunctionTier,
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
	 * Every OpenUI component, function and widget with live examples, for
	 * reviewing the library (`/settings/interactive-ui`). The widgets' `@Tool`
	 * references read the gallery's fake tool calls, as a reply's would read
	 * its own; Links cites their pages.
	 */
	setToolResultsContext({ scope: GALLERY_TOOL_SCOPE, streaming: false });
	setContext('sources', { current: indexSources([GALLERY_TOOL_SCOPE]) });

	let query = $state('');
	const needle = $derived(query.trim().toLowerCase());
	const matches = (...names: string[]) =>
		!needle || names.some((n) => n.toLowerCase().includes(needle));

	const groups = $derived(
		GALLERY_GROUPS.map((g) => ({
			...g,
			components: g.components.filter((c) => matches(c.name, ...c.examples.map((e) => e.name))),
			more: g.more.filter((e) => matches(e.name))
		})).filter((g) => g.components.length > 0 || g.more.length > 0)
	);
	const functionGroups = $derived(
		GALLERY_FUNCTION_GROUPS.map((g) => ({
			...g,
			functions: g.functions.filter((f) => matches(f.name, g.name))
		})).filter((g) => g.functions.length > 0)
	);
	const compositions = $derived(COMPOSITION_EXAMPLES.filter((e) => matches(e.name)));

	/**
	 * `?all` renders every example for a screenshot of the whole page: the app
	 * shell then grows with the gallery instead of scrolling it in a panel,
	 * where anything below the fold would be cut from a capture.
	 */
	let all = $state(false);
	onMount(() => {
		all = new URLSearchParams(location.search).has('all');
	});

	const allFunctions = GALLERY_FUNCTION_GROUPS.flatMap((g) => g.functions);
	const allComponents = GALLERY_GROUPS.flatMap((g) => g.components);
	const referenceNames = new Set(REFERENCE_COMPONENTS.map((r) => r.name));
	const missing = allComponents.filter((c) => c.examples.length === 0 && c.usedIn.length === 0);
	const covered = REFERENCE_COMPONENTS.filter((r) =>
		Object.hasOwn(openuiLibrary.components, r.name)
	);
	const adaptedCount = REFERENCE_COMPONENTS.filter((r) => r.status === 'adapted').length;

	const stats = [
		{ label: 'Components', value: Object.keys(openuiLibrary.components).length },
		{ label: 'Functions', value: allFunctions.length },
		{
			label: 'Widgets',
			value: GALLERY_GROUPS.find((g) => g.name === 'Widgets')?.components.length ?? 0
		},
		{ label: 'Examples', value: COMPONENT_EXAMPLES.length + COMPOSITION_EXAMPLES.length }
	];

	const nav = $derived([
		{ id: 'reference', label: 'Reference' },
		...groups.map((g) => ({ id: g.id, label: g.name })),
		...(functionGroups.length ? [{ id: 'functions', label: 'Functions' }] : []),
		...(compositions.length ? [{ id: 'compositions', label: 'Compositions' }] : [])
	]);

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

	const TIER: Record<FunctionTier, { label: string; title: string; class: string }> = {
		essential: {
			label: 'Essential',
			title: 'Taught at every tier',
			class: 'border-primary/30 text-foreground'
		},
		full: {
			label: 'Full',
			title: 'Taught at the Full tier only',
			class: 'border-border text-muted-foreground'
		},
		unlisted: {
			label: 'Not taught',
			title: 'Works in programs, but no prompt lists it',
			class: 'border-dashed border-border text-muted-foreground'
		}
	};
</script>

<div class="flex flex-col gap-6" data-openui-gallery data-gallery-all={all ? '' : undefined}>
	<!-- Summary -->
	<div class="grid grid-cols-2 gap-3 sm:grid-cols-4">
		{#each stats as stat (stat.label)}
			<div class="flex flex-col gap-0.5 rounded-xl border bg-card px-4 py-3">
				<span class="text-2xl font-semibold tabular-nums">{stat.value}</span>
				<span class="text-xs text-muted-foreground">{stat.label}</span>
			</div>
		{/each}
	</div>
	<p class="-mt-2 text-sm text-pretty text-muted-foreground">
		Reference coverage: {covered.length} of {REFERENCE_COMPONENTS.length} components ({adaptedCount}
		adapted) and all {REFERENCE_FUNCTION_COUNT} functions, plus {OURS_ONLY_COMPONENTS.length} components
		and {OURS_ONLY_FUNCTIONS.length} function of our own.
		{#if missing.length}
			<span class="text-warning-foreground">
				{missing.length} without an example: {missing.map((c) => c.name).join(', ')}.
			</span>
		{/if}
	</p>

	<!-- Search and jump links, kept in view while scrolling (not in a whole-page capture, where it would cover a slice) -->
	<div
		class="{all
			? ''
			: 'sticky top-0'} z-20 -mx-4 flex flex-col gap-2 border-b bg-background/90 px-4 py-2 backdrop-blur supports-[backdrop-filter]:bg-background/75 md:-mx-1 md:px-1"
	>
		<div class="relative">
			<SearchIcon
				class="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
				aria-hidden="true"
			/>
			<Input
				type="search"
				bind:value={query}
				placeholder="Filter by name"
				aria-label="Filter components and functions by name"
				class="h-9 pl-9"
			/>
		</div>
		<nav
			class="-mx-4 flex [scrollbar-width:none] gap-1 overflow-x-auto px-4 md:mx-0 md:flex-wrap md:px-0"
			aria-label="Gallery sections"
		>
			{#each nav as item (item.id)}
				<a
					href="#{item.id}"
					class="shrink-0 rounded-full border px-3 py-1 text-xs whitespace-nowrap text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
				>
					{item.label}
				</a>
			{/each}
		</nav>
	</div>

	{#if needle && groups.length === 0 && functionGroups.length === 0 && compositions.length === 0}
		<p class="py-8 text-center text-sm text-muted-foreground">Nothing matches “{query.trim()}”.</p>
	{/if}

	<!-- Reference comparison -->
	<section id="reference" class="scroll-mt-28">
		<SettingsSection
			title="Reference library"
			description="Every component of @openuidev/intelligent-ui-library and how it was rebuilt here, then what only this app has."
			flush
		>
			{@render referenceTable(REFERENCE_COMPONENTS, 'reference-components')}
			<h3 class="px-6 pt-5 pb-1 text-sm font-medium">Ours only</h3>
			{@render referenceTable([...OURS_ONLY_COMPONENTS, ...OURS_ONLY_FUNCTIONS], 'reference-ours')}
		</SettingsSection>
	</section>

	<!-- Components by group -->
	{#each groups as group (group.id)}
		<section id={group.id} class="scroll-mt-28">
			<SettingsSection
				title={group.name}
				description="{group.components.length} component{group.components.length === 1 ? '' : 's'}"
			>
				<div class="flex flex-col">
					{#each group.components as component (component.name)}
						{@render componentBlock(component)}
					{/each}
					{#if group.more.length}
						<div
							class="flex flex-col gap-3 border-t border-border/60 pt-5"
							data-gallery-block="more-{group.id}"
						>
							<h3 class="text-sm font-medium">More {group.name.toLowerCase()} examples</h3>
							{#each group.more as example (example.id)}
								<GalleryExample {example} />
							{/each}
						</div>
					{/if}
				</div>
			</SettingsSection>
		</section>
	{/each}

	<!-- Functions -->
	{#if functionGroups.length}
		<section id="functions" class="scroll-mt-28">
			<SettingsSection
				title="Functions"
				description="Called with @ in any expression. Each sample is evaluated live, the way a program would."
			>
				<div class="flex flex-col gap-6">
					{#each functionGroups as group (group.name)}
						<div class="flex flex-col">
							<h3 class="pb-2 text-sm font-medium">{group.name}</h3>
							<ul class="flex flex-col">
								{#each group.functions as fn (fn.name)}
									{@const result = results[fn.name]}
									<li
										id="f-{fn.name}"
										class="flex scroll-mt-28 flex-col gap-1.5 border-t border-border/60 py-3 target:bg-accent/40"
										data-gallery-function={fn.name}
									>
										<div class="flex flex-wrap items-center gap-1.5">
											<code
												class="min-w-0 pl-[2ch] -indent-[2ch] font-mono text-[13px] font-medium wrap-break-word"
												>{@render signature(fn.signature)}</code
											>
											{@render tierBadge(fn.tier)}
											{#if fn.builtin}
												<span
													class="rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground"
													>lang-core</span
												>
											{/if}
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
			</SettingsSection>
		</section>
	{/if}

	<!-- Compositions -->
	{#if compositions.length}
		<section id="compositions" class="scroll-mt-28">
			<SettingsSection
				title="Compositions"
				description="Larger programs mixing components, the way a reply might."
			>
				{#each compositions as example (example.id)}
					<GalleryExample {example} />
				{/each}
			</SettingsSection>
		</section>
	{/if}
</div>

<!-- Wraps between arguments, or inside a long union after a `|`. -->
{#snippet signature(text: string)}
	{#each signatureSegments(text) as segment, i (i)}{segment}<wbr />{/each}
{/snippet}

{#snippet tierBadge(tier: FunctionTier | undefined)}
	{#if tier}
		<span
			class="rounded-full border px-2 py-0.5 text-[11px] font-medium {TIER[tier].class}"
			title={TIER[tier].title}>{TIER[tier].label}</span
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
		class="flex scroll-mt-28 flex-col gap-3 border-t border-border/60 py-5 first:border-t-0 first:pt-0"
		data-gallery-component={component.name}
		data-gallery-block={component.name}
	>
		<!-- Inset like the example cards' contents below it. -->
		<div class="flex flex-col gap-1.5 px-3">
			<div class="flex flex-wrap items-center gap-1.5">
				<h3 class="font-mono text-sm font-semibold">{component.name}</h3>
				{@render tierBadge(component.tier)}
				{#if component.gated}
					<span
						class="rounded-full border border-dashed px-2 py-0.5 text-[11px] text-muted-foreground"
						title="Only listed in the prompt when the conversation has its tools"
						>With its tools</span
					>
				{/if}
				{#if !referenceNames.has(component.name)}
					<span class="rounded-full bg-info/10 px-2 py-0.5 text-[11px] text-info-foreground"
						>Ours only</span
					>
				{/if}
			</div>
			<!-- Wraps between arguments, continuation lines indented under the name. -->
			<code
				class="block rounded-md bg-muted/50 py-1.5 pr-2.5 pl-[calc(0.625rem+2ch)] -indent-[2ch] font-mono text-xs leading-relaxed wrap-break-word text-muted-foreground"
				data-gallery-signature>{@render signature(component.signature)}</code
			>
			{#if component.description}
				<p class="mb-2 text-[13px] text-pretty text-muted-foreground">{component.description}</p>
			{/if}
		</div>
		{#each component.examples as example (example.id)}
			<GalleryExample {example} />
		{:else}
			{#if component.usedIn.length}
				<p class="text-xs text-muted-foreground">
					No example of its own; shown in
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
