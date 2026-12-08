<script lang="ts" module>
	import {
		createStore,
		createStreamingParser,
		evaluate,
		evaluateRoot,
		isElementNode,
		type ElementNode,
		type EvaluationContext,
		type Library,
		type OpenUIError,
		type ParseResult
	} from '@openuidev/lang-core';
	import { OPENUI_ROOT, openuiLibrary } from '$lib/openui/library.js';
	import { normalizeOpenUI } from '$lib/openui/normalize.js';
	import {
		frozenEntropy,
		liveEntropy,
		volatileRuntime,
		type Entropy
	} from '$lib/openui/functions/volatile.js';

	type RuntimeFunctions = NonNullable<EvaluationContext['functions']>;

	// The library is fixed, so its schema and functions are built once for every program.
	const schema = openuiLibrary.toJSONSchema();
	const library = openuiLibrary as unknown as Library;
	const functions: RuntimeFunctions = Object.fromEntries(
		Object.entries(schema.functions ?? {}).flatMap(([name, s]) =>
			Object.hasOwn(openuiLibrary.functions, name)
				? [[name, { ...s, fn: openuiLibrary.functions[name].fn }]]
				: []
		)
	);

	/** Swaps the fns of @Random, @Pick, @Shuffle, @Now and @Today for ones drawing from `entropy`. */
	function withEntropy(base: RuntimeFunctions, entropy: Entropy): RuntimeFunctions {
		const fns = volatileRuntime(entropy);
		return {
			...base,
			...Object.fromEntries(
				Object.entries(fns).flatMap(([name, fn]) =>
					base[name] ? [[name, { ...base[name], fn }]] : []
				)
			)
		};
	}
</script>

<script lang="ts">
	import { untrack, type Snippet } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
	import LayoutDashboardIcon from '@lucide/svelte/icons/layout-dashboard';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import { failedWidget } from './widget-info.js';
	import XIcon from '@lucide/svelte/icons/x';
	import WidgetCard from '$lib/components/ai/markdown/widget-card.svelte';
	import LinkSafetyModal from '$lib/components/ai/markdown/link-safety-modal.svelte';
	import RenderNode from './render-node.svelte';
	import { isActionPlan, safeUrl, setOpenUIRuntime } from './context.js';
	import { getToolResultsContext, resolveToolReference } from '$lib/openui/tool-results.js';
	import {
		describeIssues,
		type OpenUIIssue,
		issueLine,
		issuesLabel,
		lastStatementName,
		missingToolResult,
		statementNames,
		summarizeIssues
	} from './issues.js';

	/**
	 * Renders one OpenUI Lang program: parses it as it streams, keeps its
	 * `$variables` in a store, evaluates props against it and renders the
	 * component tree. What parses renders; the rest waits (while streaming)
	 * or is listed in a warning row (once the program is complete).
	 */
	let {
		source,
		streaming = false,
		onAssistantMessage,
		fallback
	}: {
		source: string;
		/** The fence is still open: the program may grow. */
		streaming?: boolean;
		/** Sends a Button's message (@ToAssistant, or a bare Button's label) as the user's reply. */
		onAssistantMessage?: (text: string) => void;
		/**
		 * Shown instead when the finished fence holds no OpenUI statement at all
		 * (prose, or code in another language): the fence's own code block.
		 */
		fallback?: Snippet;
	} = $props();

	const LAYOUTS = new Set(['Col', 'Row', 'Grid', 'Card']);

	/** Whether a tree shows anything: a mid-stream `root = Col([` is an empty Col. */
	function hasContent(value: unknown): boolean {
		if (Array.isArray(value)) return value.some(hasContent);
		if (typeof value === 'number') return true;
		if (typeof value === 'string') return value.trim() !== '';
		if (!isElementNode(value) || isMissingResult(value)) return false;
		return !LAYOUTS.has(value.typeName) || Object.values(value.props).some(hasContent);
	}

	const parser = createStreamingParser(schema, OPENUI_ROOT);
	const store = createStore();
	/** Bumped on every store change: what re-evaluates the program against new `$variable` values. */
	let version = $state(0);

	$effect(() => {
		const unsubscribe = store.subscribe(() => version++);
		return () => {
			unsubscribe();
			store.dispose();
		};
	});

	// `@Tool(name, n?)` reads the reply's tool results, which keep arriving while it streams.
	const toolResults = getToolResultsContext();

	/**
	 * Chance and time stay put while the program is evaluated again (every
	 * `$variable` change, every streamed chunk); a click's `@Set` draws anew.
	 * See `functions/volatile.ts`.
	 */
	const entropy = frozenEntropy();

	const evaluation: EvaluationContext = {
		getState: (name) => store.get(name),
		// No Query/Mutation in this library: references are resolved by the parser.
		resolveRef: () => null,
		functions: {
			...withEntropy(functions, entropy),
			Tool: {
				...functions.Tool,
				fn: (args) =>
					resolveToolReference(toolResults, args as { name: string; n?: number }, streaming)
			}
		},
		actions: schema.actions
	};

	/** What a click's `@Set` value is evaluated in: live chance and time. */
	const clickEvaluation: EvaluationContext = {
		...evaluation,
		functions: withEntropy(evaluation.functions ?? {}, liveEntropy)
	};

	const parsed = $derived.by((): { result: ParseResult | null; crash: string | null } => {
		try {
			// Small models' slips (named arguments, components outside their [ ]) repaired first.
			return { result: parser.set(normalizeOpenUI(source, schema), !streaming), crash: null };
		} catch (e) {
			return { result: null, crash: e instanceof Error ? e.message : String(e) };
		}
	});

	/**
	 * Declared defaults go into the store before the tree renders against them
	 * (a pre-effect runs ahead of the template, also on the first render). The
	 * store only replaces values still at their default, so whatever the user
	 * changed survives the program growing or finishing.
	 */
	$effect.pre(() => {
		const declarations = parsed.result?.stateDeclarations;
		if (declarations) untrack(() => store.initialize(declarations, {}));
	});

	const evaluated = $derived.by(() => {
		void version; // a $variable changed: evaluate again
		const result = parsed.result;
		const errors: OpenUIError[] = [];
		if (!result) return { root: null, errors };
		entropy.beginPass();
		try {
			return { root: evaluateRoot(result, { ctx: evaluation, library, store, errors }), errors };
		} catch (e) {
			const message = e instanceof Error ? e.message : String(e);
			errors.push({ source: 'runtime', code: 'runtime-error', message });
			return { root: null, errors };
		}
	});

	/** The statement still being written, while the program streams; its parts are unfinished. */
	const pendingStatement = $derived(
		streaming && parsed.result?.meta.incomplete ? lastStatementName(source) : undefined
	);

	function isPartial(node: ElementNode): boolean {
		if (!streaming || !node.partial) return false;
		// An inline part's id is `<statement>.<n>`; a statement's own part carries its name.
		const statement = node.statementId ?? node.componentId?.split('.')[0];
		return !statement || !pendingStatement || statement === pendingStatement;
	}

	/** Where an `@Tool(…)` found no result: `statement:component:prop`. */
	const missingResults = $derived(
		new Set(
			evaluated.errors.flatMap((e) => {
				const prop = missingToolResult(e.message)?.prop;
				return prop && e.component ? [`${e.statementId ?? ''}:${e.component}:${prop}`] : [];
			})
		)
	);

	/** A part fed by an `@Tool(…)` that found nothing: the issue names the cause, the part shows nothing. */
	function isMissingResult(node: ElementNode): boolean {
		if (missingResults.size === 0) return false;
		return Object.entries(node.props).some(
			([prop, value]) =>
				value == null && missingResults.has(`${node.statementId ?? ''}:${node.typeName}:${prop}`)
		);
	}

	/** What couldn't be shown, once the program is complete (mid-stream errors are transient). */
	const issues = $derived.by(() => {
		if (streaming) return [];
		return describeIssues([
			...(parsed.crash
				? [{ code: 'parse-exception' as const, message: 'The program couldn’t be read.' }]
				: []),
			...(parsed.result?.meta.errors ?? []).filter((e) => e.severity !== 'warning'),
			...evaluated.errors
		]);
	});

	/**
	 * The parts showing their own error card (`statement:component`), which
	 * reports their issue instead of the warning row. A part inline in a
	 * statement (`root = Col([Links(…)])`) has no statement of its own, so it
	 * goes by its component.
	 */
	const claimed = new SvelteSet<string>();
	const partKey = (node: ElementNode) => `${node.statementId ?? ''}:${node.typeName}`;
	const concerns = (issue: OpenUIIssue, key: string) => {
		const [statementId, component] = key.split(':');
		return issue.component === component && (!statementId || issue.statementId === statementId);
	};
	/** The warning row's issues: what no part's own error card already says. */
	const rowIssues = $derived(issues.filter((i) => ![...claimed].some((key) => concerns(i, key))));

	/** Nothing rendered (yet): the card names the widget it is about, when it is one. */
	const failed = $derived(
		failedWidget(
			source,
			issues.map((i) => i.component)
		)
	);

	/** The finished fence isn't OpenUI at all: no `name = …` statement parsed. */
	const notAProgram = $derived(
		!streaming && !parsed.crash && (parsed.result?.meta.statementCount ?? 0) === 0
	);

	let pendingUrl = $state<string | null>(null);

	function openUrl(url: string) {
		const safe = safeUrl(url);
		if (safe) pendingUrl = safe;
	}

	function runAction(action: unknown, label: string) {
		// Buttons are disabled while streaming; this is the backstop for anything else.
		if (streaming) return;
		actionFailedAt = null;
		const steps = isActionPlan(action)
			? action.steps
			: [{ type: 'continue_conversation' as const, message: label }];
		for (const step of steps) {
			try {
				switch (step.type) {
					case 'set':
						store.set(step.target, evaluate(step.valueAST, clickEvaluation));
						break;
					case 'reset': {
						// Back to the declared default. A variable the program never declares (the
						// parser gives it a null default) is left alone: a null would break the
						// Slider or Checkbox bound to it.
						const defaults = parsed.result?.stateDeclarations ?? {};
						const declared = statementNames(source);
						for (const target of step.targets) {
							if (declared.has(target) && Object.hasOwn(defaults, target)) {
								store.set(target, defaults[target], { pristine: true });
							}
						}
						break;
					}
					case 'continue_conversation':
						if (step.message.trim()) onAssistantMessage?.(step.message.trim());
						break;
					case 'open_url':
						openUrl(step.url);
						break;
					// `run` (Query/Mutation) and custom actions aren't part of this library.
				}
			} catch (e) {
				// Later steps may build on this one (set, then send): the action stops here.
				console.warn(`[openui] The ${step.type} step of “${label}” failed:`, e);
				actionFailedAt = performance.now();
				return;
			}
		}
	}

	/** When a Button's action last failed: a quiet note under the program until it times out. */
	let actionFailedAt = $state<number | null>(null);

	$effect(() => {
		if (actionFailedAt === null) return;
		const timer = setTimeout(() => (actionFailedAt = null), 6000);
		return () => clearTimeout(timer);
	});

	setOpenUIRuntime({
		store,
		evaluation,
		get version() {
			return version;
		},
		get streaming() {
			return streaming;
		},
		isPartial,
		missingToolResult: isMissingResult,
		issueFor: (node) => issues.find((i) => concerns(i, partKey(node)))?.text,
		claimIssue(node) {
			const key = partKey(node);
			claimed.add(key);
			return () => claimed.delete(key);
		},
		runAction,
		openUrl
	});
</script>

{#if evaluated.root && hasContent(evaluated.root)}
	<div class="@container my-4 flex min-w-0 flex-col gap-2" data-openui>
		<RenderNode value={evaluated.root} />
		<div class="contents" aria-live="polite">
			{#if actionFailedAt !== null}
				<p
					class="flex items-center gap-1.5 rounded-md border border-warning/30 bg-warning/5 py-1 pr-1 pl-2 text-xs text-warning-foreground"
					role="note"
					data-openui-action-error
				>
					{@render notice('That action couldn’t run', 'flex-1')}
					<button
						type="button"
						class="shrink-0 rounded-sm p-0.5 opacity-70 hover:opacity-100 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
						aria-label="Dismiss"
						onclick={() => (actionFailedAt = null)}
					>
						<XIcon class="size-3.5" aria-hidden="true" />
					</button>
				</p>
			{/if}
		</div>
		{#if rowIssues.length > 0}
			<details
				class="group/issues rounded-lg border border-warning/30 bg-warning/5 text-xs"
				data-openui-issues
			>
				<summary
					class="flex cursor-pointer list-none items-center gap-2 rounded-lg px-3 py-2 text-warning-foreground select-none focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none [&::-webkit-details-marker]:hidden"
					aria-label={issuesLabel(rowIssues)}
				>
					{@render notice(summarizeIssues(rowIssues), 'flex-1 font-medium')}
					<ChevronDownIcon
						class="size-3.5 shrink-0 opacity-70 transition-transform group-open/issues:rotate-180 motion-reduce:transition-none"
						aria-hidden="true"
					/>
				</summary>
				<div class="flex flex-col gap-2 border-t border-warning/20 py-2 pr-3 pl-3">
					{@render issueList(rowIssues)}
					{@render sourceToggle('ml-5')}
				</div>
			</details>
		{/if}
	</div>
{:else if streaming}
	<WidgetCard
		icon={failed?.icon ?? LayoutDashboardIcon}
		status="loading"
		loadingLabel={failed ? `Loading ${failed.label}…` : 'Building UI…'}
	/>
{:else if notAProgram && fallback}
	<div class="my-4 flex min-w-0 flex-col gap-1.5 [&>*:last-child]:my-0" data-openui-fallback>
		<p class="flex items-center gap-1.5 text-xs text-warning-foreground" role="note">
			{@render notice('Couldn’t display this as UI — showing the source')}
		</p>
		{@render fallback()}
	</div>
{:else}
	<!-- Nothing to show: a quiet card in the widgets' style naming what failed; the technical part stays folded away. -->
	<div class="contents" data-openui-error>
		<WidgetCard
			icon={failed?.icon ?? LayoutDashboardIcon}
			status="error"
			errorLabel={failed
				? `Could not render ${failed.label}`
				: 'Could not render this part of the reply'}
			reason={issues.length === 0
				? 'There was nothing in it to show.'
				: issues.length === 1
					? issues[0].text
					: `${issues[0].text} And ${issues.length - 1} more.`}
			details={issues.length > 1 || source.trim() ? errorDetails : undefined}
		/>
	</div>
{/if}

<!-- The error card's "Show details": every issue when there are several, and the program as written. -->
{#snippet errorDetails()}
	<div class="flex flex-col gap-2">
		{#if issues.length > 1}{@render issueList(issues)}{/if}
		{#if source.trim()}
			<pre
				class="max-h-48 overflow-auto rounded-lg bg-muted/50 p-2.5 font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-muted-foreground"
				data-openui-source>{source}</pre>
		{/if}
	</div>
{/snippet}

<!-- A warning's icon and text: the warning row's summary and the hint above the fallback. -->
{#snippet notice(text: string, textClass = '')}
	<TriangleAlertIcon class="size-3.5 shrink-0" aria-hidden="true" />
	<span class="min-w-0 {textClass}">{text}</span>
{/snippet}

<!-- Every issue, with the source line it points at: in the warning row's details and on the error card. -->
{#snippet issueList(list: OpenUIIssue[])}
	<ul class="list-disc space-y-1.5 pl-5 text-muted-foreground">
		{#each list as issue, i (i)}
			{@const line = issueLine(source, issue)}
			<li class="min-w-0" title={issue.detail}>
				<span data-openui-issue-text>{issue.text}</span>
				{#if line}
					<code
						class="mt-0.5 block truncate font-mono text-[11px] text-muted-foreground/80"
						title={line}
						data-openui-issue-line>{line}</code
					>
				{/if}
			</li>
		{/each}
	</ul>
{/snippet}

<!-- The program as written, collapsed: on the error card and in the warning row's details. -->
{#snippet sourceToggle(indent: string)}
	{#if source.trim()}
		<details class="{indent} text-xs" data-openui-source>
			<summary
				class="w-fit cursor-pointer rounded-sm text-muted-foreground select-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
			>
				Show source
			</summary>
			<pre
				class="mt-2 max-h-48 overflow-auto rounded-lg bg-muted/50 p-2.5 font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-muted-foreground">{source}</pre>
		</details>
	{/if}
{/snippet}

<LinkSafetyModal
	url={pendingUrl ?? ''}
	isOpen={pendingUrl !== null}
	onClose={() => (pendingUrl = null)}
	onConfirm={() => {
		if (pendingUrl) window.open(pendingUrl, '_blank', 'noopener,noreferrer');
		pendingUrl = null;
	}}
/>
