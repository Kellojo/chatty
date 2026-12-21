<script lang="ts">
	import type { NestedToolCall } from '$lib/code-exec-tool.js';
	import { describeTool } from '$lib/tool-meta.js';
	import { formatElapsed } from '$lib/formats.js';
	import { now } from '$lib/state/now.svelte.js';
	import { cn } from '$lib/utils.js';
	import ToolIcon from './ToolIcon.svelte';
	import Loader2Icon from '@lucide/svelte/icons/loader-2';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import CircleSlashIcon from '@lucide/svelte/icons/circle-slash';
	import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';

	/**
	 * The tool calls a code_exec script made, as rows like the chat's own tool calls:
	 * icon, label, detail and status, each opening to its input and result.
	 */
	let {
		calls,
		active
	}: {
		calls: NestedToolCall[];
		/** The script still runs; when not, a call still "running" was stopped. */
		active: boolean;
	} = $props();

	let openId = $state<string | null>(null);

	function parse(input: string | undefined): unknown {
		if (!input) return undefined;
		try {
			return JSON.parse(input);
		} catch {
			return undefined;
		}
	}

	/** Indented JSON, unless it fits on one short line anyway. */
	function pretty(text: string | undefined): string {
		if (!text) return '';
		const trimmed = text.trim();
		if (!/^[[{]/.test(trimmed) || trimmed.endsWith('…') || trimmed.length <= 80) return text;
		try {
			return JSON.stringify(JSON.parse(trimmed), null, 2);
		} catch {
			return text;
		}
	}

	/** Tool calls are often quicker than a second: show those in ms. */
	function took(ms: number): string {
		return ms < 1000 ? `${Math.max(0, Math.round(ms))}ms` : formatElapsed(ms);
	}

	const rows = $derived(
		calls.map((call) => {
			const status = call.status === 'running' && !active ? 'stopped' : call.status;
			return { call, status, display: describeTool(call.tool, parse(call.input)) };
		})
	);
</script>

<div>
	<p class="mb-1 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
		Tool calls
	</p>
	<ul class="flex flex-col">
		{#each rows as { call, status, display } (call.id)}
			{@const hasDetails = !!(call.input || call.preview || call.error)}
			{@const isOpen = openId === call.id}
			{@const duration =
				status === 'running'
					? took(now() - call.startedAt)
					: call.durationMs !== undefined
						? took(call.durationMs)
						: null}
			<li>
				<button
					type="button"
					class={cn(
						'group/nested flex w-full min-w-0 items-center gap-2.5 rounded-md px-2 py-1 text-left text-xs transition-colors pointer-coarse:py-2',
						hasDetails
							? 'hover:bg-accent/60 focus-visible:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none'
							: 'cursor-default'
					)}
					aria-expanded={hasDetails ? isOpen : undefined}
					disabled={!hasDetails}
					onclick={() => (openId = isOpen ? null : call.id)}
				>
					<span
						class={cn(
							'flex size-4 shrink-0 items-center justify-center text-muted-foreground',
							status === 'failed' && 'text-destructive'
						)}
					>
						{#if status === 'running'}
							<Loader2Icon class="size-3 animate-spin" />
						{:else if status === 'stopped'}
							<CircleSlashIcon class="size-3" aria-hidden="true" />
							<span class="sr-only">Stopped</span>
						{:else if status === 'failed'}
							<TriangleAlertIcon class="size-3" />
						{:else}
							<ToolIcon kind={display.kind} class="size-3" />
						{/if}
					</span>
					<span class="min-w-0 truncate font-medium text-foreground/90" title={display.label}
						>{display.label}</span
					>
					{#if display.detail}
						<span
							class={cn(
								'min-w-0 shrink-[999] truncate text-muted-foreground',
								!display.prose && 'font-mono'
							)}
							title={display.detail}>{display.detail}</span
						>
					{:else if call.server && !display.server}
						<span class="min-w-0 shrink-[999] truncate text-muted-foreground">{call.server}</span>
					{/if}
					<span class="ml-auto flex shrink-0 items-center gap-1.5 pl-2 text-muted-foreground">
						{#if status === 'failed'}
							<span class="text-destructive">Failed</span>
						{:else if status === 'stopped'}
							<span>Stopped</span>
						{/if}
						{#if duration}
							<span class="tabular-nums">{duration}</span>
						{/if}
						<ChevronRightIcon
							aria-hidden="true"
							class={cn(
								'size-3 transition',
								hasDetails
									? 'opacity-50 group-hover/nested:opacity-100 group-focus-visible/nested:opacity-100'
									: 'invisible',
								isOpen && 'rotate-90 opacity-100'
							)}
						/>
					</span>
				</button>
				{#if isOpen && hasDetails}
					<div class="mt-1 mb-2 ml-1 flex flex-col gap-2 sm:ml-8">
						{#if call.input && call.input !== '{}'}
							<pre
								class="max-h-40 overflow-auto rounded-md border bg-muted/40 p-2 font-mono text-xs [overflow-wrap:anywhere] whitespace-pre-wrap">{pretty(
									call.input
								)}</pre>
						{/if}
						{#if call.error}
							<pre
								class="max-h-40 overflow-auto rounded-md border border-destructive/30 bg-muted/40 p-2 font-mono text-xs [overflow-wrap:anywhere] whitespace-pre-wrap text-destructive">{call.error}</pre>
						{:else if call.preview}
							<pre
								class="max-h-40 overflow-auto rounded-md border bg-muted/40 p-2 font-mono text-xs [overflow-wrap:anywhere] whitespace-pre-wrap">{pretty(
									call.preview
								)}</pre>
						{/if}
					</div>
				{/if}
			</li>
		{/each}
	</ul>
</div>
