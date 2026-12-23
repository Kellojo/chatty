<script lang="ts">
	import { untrack } from 'svelte';
	import {
		describeTool,
		detailCoversInput,
		isToolPending,
		subagentActivity,
		toolFailed,
		toolOutcome,
		type SubagentPhase
	} from '$lib/tool-meta.js';
	import { resolveBrand } from '$lib/provider-brand.js';
	import ProviderIcon from '$lib/components/app/ProviderIcon.svelte';
	import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
	import { cn } from '$lib/utils.js';
	import { toolName } from '$lib/components/app/timeline.js';
	import { formatElapsed } from '$lib/formats.js';
	import { now } from '$lib/state/now.svelte.js';
	import DiffStat from '$lib/components/app/DiffStat.svelte';
	import { AGENT_RUN_TOOLS } from '$lib/agent-run-tool.js';
	import AgentRunRow from './AgentRunRow.svelte';
	import SubagentRow from './SubagentRow.svelte';
	import AgentRow, { type AgentRowTone } from './AgentRow.svelte';
	import AgentRowLinks from './AgentRowLinks.svelte';
	import AgentRowSection from './AgentRowSection.svelte';
	import { CODING_SUBAGENT_TOOL, RUN_SUBAGENT_TOOL } from '$lib/subagent-tool.js';
	import { codingSubagentHref, subagentLink } from '$lib/components/app/subagent-links.js';
	import { getChatViewContext } from '$lib/components/app/chat-view-context.js';
	import { outputNotLoaded } from '$lib/tool-output.js';
	import { getToolOutputLoader } from './tool-output-context.js';
	import ToolIcon from './ToolIcon.svelte';
	import Loader2Icon from '@lucide/svelte/icons/loader-2';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import CircleSlashIcon from '@lucide/svelte/icons/circle-slash';
	import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
	import { TOOL_BODY_LIMIT, truncateHead, truncateTail } from './truncate.js';
	import NestedToolCalls from './NestedToolCalls.svelte';
	import { CODE_EXEC_TOOL, nestedCallsSummary, readNestedToolCalls } from '$lib/code-exec-tool.js';

	type ToolPart = {
		type: string;
		toolCallId: string;
		state: 'input-streaming' | 'input-available' | 'output-available' | 'output-error';
		input?: unknown;
		output?: unknown;
		errorText?: string;
		/** A result the tool will still replace (a code_exec script reporting its tool calls). */
		preliminary?: boolean;
	};

	// `active`: the response this call belongs to is still being generated. If not,
	// a call without a result was interrupted and will never finish.
	let {
		part,
		active = true,
		class: className
	}: { part: ToolPart; active?: boolean; class?: string } = $props();

	let open = $state(false);
	/** Shows the untruncated result instead of its first/last TOOL_BODY_LIMIT chars. */
	let showFull = $state(false);

	const name = $derived(toolName(part));
	const display = $derived(describeTool(name, part.input));
	const outcome = $derived(toolOutcome(name, part.output));
	const incomplete = $derived(isToolPending(part));
	const running = $derived(incomplete && active);
	const interrupted = $derived(incomplete && !active);
	const failed = $derived(toolFailed(part));

	// Subagents get a two-line row: status + task, then what they're doing or found.
	const subagent = $derived(display.kind === 'subagent');
	// A subagent can keep working after its parent turn ends; trust its own status then.
	const subagentRunning = $derived(
		running || (incomplete && (part.input as { running?: unknown } | undefined)?.running === true)
	);
	const phase = $derived<SubagentPhase>(
		subagentRunning ? 'running' : interrupted ? 'stopped' : failed ? 'failed' : 'done'
	);
	const SUBAGENT_TONE: Record<SubagentPhase, AgentRowTone> = {
		running: 'working',
		done: 'done',
		failed: 'failed',
		stopped: 'stopped'
	};
	const PHASE_LABEL: Record<SubagentPhase, string> = {
		running: 'Running',
		done: 'Done',
		failed: 'Failed',
		stopped: 'Stopped'
	};
	const activity = $derived(
		subagent
			? subagentActivity(
					part.input,
					part.state === 'output-error' ? part.errorText : part.output,
					phase
				)
			: null
	);
	const chat = getChatViewContext();
	/** Where to read along with a coding task's subagent. */
	const chatLinks = $derived.by(() => {
		if (name !== CODING_SUBAGENT_TOOL || !chat) return [];
		const href = codingSubagentHref(chat().conversationId, part.toolCallId, part.input);
		return href ? [subagentLink(href, phase === 'running')] : [];
	});
	/** How long the subagent has been at work (live) or took, when T3 says. */
	const subagentDuration = $derived.by(() => {
		if (!subagent) return null;
		const args = (part.input ?? {}) as { startedAt?: unknown; completedAt?: unknown };
		if (typeof args.startedAt !== 'number') return null;
		if (phase === 'running') return formatElapsed(now() - args.startedAt);
		return typeof args.completedAt === 'number'
			? formatElapsed(args.completedAt - args.startedAt)
			: null;
	});
	const brand = $derived.by(() => {
		const args = (part.input ?? {}) as { provider?: unknown };
		return typeof args.provider === 'string' ? resolveBrand(args.provider) : null;
	});

	function asPrettyJson(value: unknown): string {
		try {
			return JSON.stringify(value, null, 2) ?? String(value);
		} catch {
			return String(value);
		}
	}

	/** Unwraps a JSON string so structured results read as indented JSON. */
	function prettyText(text: string): string {
		const trimmed = text.trim();
		if (!/^[[{]/.test(trimmed)) return text;
		try {
			return JSON.stringify(JSON.parse(trimmed), null, 2);
		} catch {
			return text;
		}
	}

	/**
	 * Coding-agent items often only carry bookkeeping (`{ kind }`, `{ status: 'completed' }`,
	 * `{ done: true }`); showing that as a body adds clicks without information.
	 */
	function isTrivial(value: unknown): boolean {
		if (value == null) return true;
		if (typeof value !== 'object' || Array.isArray(value)) return false;
		return Object.entries(value).every(
			([key, v]) =>
				v == null ||
				typeof v === 'boolean' ||
				((key === 'kind' || key === 'status') && typeof v === 'string')
		);
	}

	function outputText(output: unknown): string {
		if (isTrivial(output) || diffStat) return '';
		if (typeof output === 'string') return output;
		if (typeof output === 'object') {
			const content = (output as { content?: unknown }).content;
			if (Array.isArray(content)) {
				const texts = content.map((c) =>
					c && typeof c === 'object' && 'text' in c ? String((c as { text: unknown }).text) : null
				);
				if (texts.every((t) => t !== null)) return prettyText(texts.join('\n'));
			}
			// Coding-agent command results carry the terminal output as a string,
			// or only a note when the output was never fetched.
			const result = output as { output?: unknown; note?: unknown; exitCode?: unknown };
			if (typeof result.output === 'string') return result.output;
			if (typeof result.note === 'string' && Object.keys(result).length <= 2) return '';
		}
		return asPrettyJson(output);
	}

	function inputText(input: unknown): string {
		if (isTrivial(input)) return '';
		const args = input as Record<string, unknown> | null;
		// A subagent's input is its task prompt; the rest is shown in the row itself.
		if (display.kind === 'subagent' && typeof args?.prompt === 'string') return args.prompt;
		if (args && Array.isArray(args.files) && Object.keys(args).length === 1) {
			return args.files.join('\n');
		}
		// Show code and commands as written instead of an escaped JSON string.
		for (const key of ['command', 'code']) {
			const value = args?.[key];
			if (typeof value === 'string' && Object.keys(args ?? {}).length === 1) return value;
		}
		return asPrettyJson(input);
	}

	/** Terminal output matters most at the end (summary, error), so start scrolled there. */
	function scrollToEnd(node: HTMLElement) {
		if (display.kind === 'command') node.scrollTop = node.scrollHeight;
	}

	const exitCode = $derived(
		part.output && typeof part.output === 'object'
			? (part.output as { exitCode?: unknown }).exitCode
			: undefined
	);
	/** Line counts reported by coding-agent file edits. */
	const diffStat = $derived.by(() => {
		const out = part.output as { additions?: unknown; deletions?: unknown } | undefined;
		if (!out || typeof out !== 'object') return null;
		const keys = Object.keys(out);
		if (keys.length !== 2 || !keys.every((k) => k === 'additions' || k === 'deletions'))
			return null;
		return {
			insertions: typeof out.additions === 'number' ? out.additions : 0,
			deletions: typeof out.deletions === 'number' ? out.deletions : 0
		};
	});
	/** Whether outputText() would be non-empty, without serialising the output. */
	function hasOutputText(output: unknown): boolean {
		if (isTrivial(output) || diffStat) return false;
		if (typeof output === 'string') return output !== '';
		if (typeof output === 'object') {
			const content = (output as { content?: unknown }).content;
			if (Array.isArray(content)) {
				const texts = content.map((c) =>
					c && typeof c === 'object' && 'text' in c ? String((c as { text: unknown }).text) : null
				);
				if (texts.every((t) => t !== null)) return texts.some((t) => t !== '');
			}
			const result = output as { output?: unknown; note?: unknown };
			if (typeof result.output === 'string') return result.output !== '';
			if (typeof result.note === 'string' && Object.keys(result).length <= 2) return false;
		}
		return true;
	}

	// The message being streamed is replaced on every chunk, so anything derived
	// from it re-runs per token. Serialising large tool inputs/outputs is the
	// expensive part: only do it once the body is actually shown (or, for a
	// failed call, to summarise its error).
	const hasResult = $derived(
		part.state === 'output-error' ? !!part.errorText : hasOutputText(part.output)
	);
	// An output left out of the messages is fetched once the step is opened.
	const loadOutput = getToolOutputLoader();
	const loadable = $derived(!!loadOutput && outputNotLoaded(part.output));
	let loadedOutput = $state<string | null>(null);
	let loadingOutput = $state(false);
	let loadError = $state<string | null>(null);
	let toggle = $state<HTMLButtonElement | null>(null);

	async function fetchOutput() {
		if (!loadOutput || !loadable || loadedOutput !== null || loadingOutput) return;
		loadingOutput = true;
		loadError = null;
		try {
			loadedOutput = await loadOutput(part.toolCallId);
		} catch (e) {
			loadError = e instanceof Error ? e.message : 'Could not load the output';
		} finally {
			loadingOutput = false;
		}
	}

	// Also for a step already open when it finishes.
	$effect(() => {
		if (open && loadable) untrack(() => void fetchOutput());
	});

	const inputBody = $derived(open ? truncateHead(inputText(part.input)) : '');
	const resultText = $derived(
		open || failed
			? part.state === 'output-error'
				? (part.errorText ?? '')
				: (loadedOutput ?? withoutCallTrace(outputText(part.output)))
			: ''
	);

	/** The model's summary of a script's tool calls; the list above already shows them. */
	function withoutCallTrace(text: string): string {
		if (name !== CODE_EXEC_TOOL || !text) return text;
		return text.replace(/\n*Tool calls \(\d+\): [^\n]*$/, '').trimEnd();
	}
	const resultTruncated = $derived(resultText.length > TOOL_BODY_LIMIT);
	// Terminal output keeps its end, where the summary or error is.
	const resultBody = $derived(
		showFull || !resultTruncated
			? resultText
			: display.kind === 'command'
				? truncateTail(resultText)
				: truncateHead(resultText)
	);
	// Don't repeat an input the row already shows in full (a short command, a query).
	const showInput = $derived(
		!isTrivial(part.input) && !detailCoversInput(part.input, display.detail)
	);
	/** Failed calls without a detail show the first line of their error instead. */
	const detail = $derived(display.detail ?? (failed ? errorSummary(resultText) : null));

	/** First line of an error, without the coding agent's generic lead-in. */
	function errorSummary(text: string): string | null {
		const line = text.split('\n').find((l) => l.trim());
		if (!line) return null;
		const cause = line.replace(/^The coding agent reported an error:\s*/i, '');
		return cause ? cause.charAt(0).toUpperCase() + cause.slice(1) : line;
	}
	/** The tools a code_exec script called, live while it runs. */
	const nestedCalls = $derived(name === CODE_EXEC_TOOL ? readNestedToolCalls(part.output) : []);
	const nestedSummary = $derived(nestedCallsSummary(nestedCalls, running));
	const hasBody = $derived(showInput || hasResult || running || loadable || nestedCalls.length > 0);
	const hasOutput = $derived(hasResult || !!loadedOutput);
	const labelled = $derived(
		(showInput && hasOutput) || (nestedCalls.length > 0 && (showInput || hasOutput))
	);
</script>

{#snippet brandMark()}
	{#if brand}<ProviderIcon {brand} class="size-3.5 shrink-0" />{/if}
{/snippet}

{#snippet subagentDetails()}
	<!-- While it works: its chat, then what it was asked. Once it's done: what it found first. -->
	{#if phase === 'running'}
		<AgentRowLinks links={chatLinks} />
		{#if showInput}
			<AgentRowSection label="Task" text={inputBody} />
		{/if}
		{#if !resultText && chatLinks.length === 0}
			<p class="text-xs text-muted-foreground">Running…</p>
		{/if}
	{/if}
	<!-- The whole result: the section cuts it to fit and offers the rest, like Chatty's own agents. -->
	{#if resultText}
		{#if failed}
			<AgentRowSection label="Error" text={resultText} tone="error" />
		{:else}
			<AgentRowSection label="Result" text={resultText} markdown />
		{/if}
	{/if}
	{#if phase !== 'running'}
		{#if showInput}
			<AgentRowSection label="Task" text={inputBody} />
		{/if}
		<AgentRowLinks links={chatLinks} />
	{/if}
{/snippet}

{#if AGENT_RUN_TOOLS.has(name)}
	<AgentRunRow {part} {name} {active} />
{:else if name === RUN_SUBAGENT_TOOL}
	<SubagentRow part={part as never} {active} />
{:else}
	<div class={cn('w-full min-w-0 text-sm', className)}>
		{#if subagent}
			<!-- The same row as Chatty's own agents (AgentRow), so both read alike. -->
			<AgentRow
				tone={SUBAGENT_TONE[phase]}
				status={PHASE_LABEL[phase]}
				title={display.detail ?? display.label}
				{activity}
				activityInBody={(phase === 'done' || phase === 'failed') && !!resultText}
				duration={subagentDuration}
				durationHint={subagentDuration
					? phase === 'running'
						? `Running for ${subagentDuration}`
						: `Took ${subagentDuration}`
					: undefined}
				bind:open
				leading={brand ? brandMark : undefined}
				body={hasBody ? subagentDetails : undefined}
				anchor={part.toolCallId}
			/>
		{:else}
			<button
				bind:this={toggle}
				type="button"
				class={cn(
					'group/tool flex w-full min-w-0 items-center gap-2.5 rounded-md px-2 py-1 text-left transition-colors pointer-coarse:py-2',
					hasBody
						? 'hover:bg-accent/60 focus-visible:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none'
						: 'cursor-default'
				)}
				aria-expanded={hasBody ? open : undefined}
				disabled={!hasBody}
				onclick={() => (open = !open)}
			>
				<span
					class={cn(
						'flex size-5 shrink-0 items-center justify-center text-muted-foreground',
						failed && 'text-destructive'
					)}
				>
					{#if running}
						<Loader2Icon class="size-3.5 animate-spin" />
					{:else if interrupted}
						<!-- The message footer explains the stop; the row only marks which call it hit. -->
						<CircleSlashIcon class="size-3.5" aria-hidden="true" />
						<span class="sr-only">Stopped</span>
					{:else if failed}
						<TriangleAlertIcon class="size-3.5" />
					{:else}
						<ToolIcon kind={display.kind} class="size-3.5" />
					{/if}
				</span>
				<!-- Labels can be long (e.g. a secret request's prompt); truncate instead of overflowing. -->
				<span
					class={cn(
						'min-w-0 truncate font-medium text-foreground/90',
						// A short label stays whole; what's beside it gives way.
						(nestedSummary || display.label.length <= 24) && 'shrink-0'
					)}
					title={display.label}>{display.label}</span
				>
				{#if detail}
					<span
						class={cn(
							// Shrinks far faster than the label, so the excerpt gives way first.
							'min-w-0 shrink-[999] truncate text-xs',
							// The icon and "Failed" already say it went wrong; the excerpt stays readable grey.
							'text-muted-foreground',
							!display.prose && display.detail && 'font-mono'
						)}
						title={detail}>{detail}</span
					>
				{/if}
				<span class="ml-auto flex shrink-0 items-center gap-1.5 pl-2 text-xs text-muted-foreground">
					{#if failed && display.kind !== 'error'}
						<span class="text-destructive">
							{typeof exitCode === 'number' && exitCode !== 0 ? `Exit ${exitCode}` : 'Failed'}
						</span>
					{:else if outcome}
						<span class={outcome.negative ? 'text-destructive' : undefined}>{outcome.label}</span>
						{#if outcome.answer}
							<!-- The user's own words: answers to questions, notes on approvals. -->
							<span class="max-w-40 truncate text-foreground/80 sm:max-w-64" title={outcome.answer}
								>“{outcome.answer}”</span
							>
						{/if}
					{:else if diffStat}
						<DiffStat diff={diffStat} />
					{:else if nestedSummary}
						<span class="max-w-36 truncate sm:max-w-64" title={nestedSummary}>{nestedSummary}</span>
					{/if}
					<ChevronRightIcon
						aria-hidden="true"
						class={cn(
							'size-3.5 transition',
							hasBody
								? 'opacity-50 group-hover/tool:opacity-100 group-focus-visible/tool:opacity-100'
								: 'invisible',
							open && 'rotate-90 opacity-100'
						)}
					/>
				</span>
			</button>
		{/if}
		{#if open && hasBody && !subagent}
			<div class="mt-1 mb-2 ml-1 flex flex-col gap-2 sm:ml-9" aria-busy={loadingOutput}>
				{#if nestedCalls.length > 0}
					<NestedToolCalls calls={nestedCalls} active={running} />
				{/if}
				{#if showInput}
					<div>
						{#if labelled}
							<p class="mb-1 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
								{subagent ? 'Task' : 'Input'}
							</p>
						{/if}
						<pre
							class="max-h-64 overflow-auto rounded-md border bg-muted/40 p-2 font-mono text-xs [overflow-wrap:anywhere] whitespace-pre-wrap">{inputBody}</pre>
					</div>
				{/if}
				{#if running && !resultBody}
					<p class="text-xs text-muted-foreground">Running…</p>
				{/if}
				{#if loadingOutput}
					<p class="text-xs text-muted-foreground" role="status">Loading output…</p>
				{:else if loadError}
					<p class="flex flex-wrap items-center gap-x-2 text-xs text-destructive" role="alert">
						Couldn't load the output: {loadError}
						<button
							type="button"
							class="rounded py-1 font-medium text-foreground underline underline-offset-2 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none pointer-coarse:py-2.5"
							onclick={() => {
								// This button goes away while it loads; keyboard focus stays with the step.
								toggle?.focus();
								void fetchOutput();
							}}>Try again</button
						>
					</p>
				{:else if loadedOutput === ''}
					<p class="text-xs text-muted-foreground">No output</p>
				{/if}
				{#if resultBody}
					<div>
						{#if labelled}
							<p class="mb-1 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
								{failed ? 'Error' : subagent ? 'Result' : 'Output'}
							</p>
						{/if}
						<pre
							{@attach (node) => {
								void showFull;
								scrollToEnd(node);
							}}
							class={cn(
								'max-h-64 overflow-auto rounded-md border bg-muted/40 p-2 font-mono text-xs [overflow-wrap:anywhere] whitespace-pre-wrap',
								failed && 'border-destructive/30 text-destructive'
							)}>{resultBody}</pre>
						{#if resultTruncated}
							<button
								type="button"
								class="mt-1 rounded text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
								aria-pressed={showFull}
								onclick={() => (showFull = !showFull)}
							>
								{showFull
									? 'Show less'
									: `Show full output (${resultText.length.toLocaleString()} chars)`}
							</button>
						{/if}
					</div>
				{/if}
			</div>
		{/if}
	</div>
{/if}
