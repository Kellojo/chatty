<script lang="ts">
	import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
	import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
	import CircleMinusIcon from '@lucide/svelte/icons/circle-minus';
	import CircleStopIcon from '@lucide/svelte/icons/circle-stop';
	import CircleXIcon from '@lucide/svelte/icons/circle-x';
	import LoaderCircleIcon from '@lucide/svelte/icons/loader-circle';
	import { runKind, type RunKind } from '$lib/agent-display.js';
	import { cn } from '$lib/utils.js';
	import type { AgentRunStatus } from '$lib/types.js';

	let {
		status,
		label = false,
		stopped = false,
		class: className
	}: {
		status: AgentRunStatus;
		/** A failed run the user stopped on purpose: shown neutral, not as an error. */
		stopped?: boolean;
		/** Show the status word next to the icon (a pill), instead of an icon tile. */
		label?: boolean;
		class?: string;
	} = $props();

	const kind = $derived(runKind({ status, error: stopped ? 'Stopped by user' : null }));

	const TEXT: Record<RunKind, string> = {
		running: 'Running',
		success: 'Succeeded',
		waiting: 'Needs you',
		dismissed: 'Dismissed',
		stopped: 'Stopped',
		failed: 'Failed'
	};

	/** Tints in the same hues as the run strip squares (RUN_KINDS), so both read alike. */
	const TONES: Record<RunKind, string> = {
		success:
			'bg-emerald-500/10 text-emerald-700 ring-emerald-500/25 dark:bg-emerald-400/15 dark:text-emerald-300 dark:ring-emerald-400/25',
		failed:
			'bg-red-500/10 text-red-700 ring-red-500/25 dark:bg-red-400/15 dark:text-red-300 dark:ring-red-400/25',
		stopped: 'bg-muted text-muted-foreground ring-border',
		dismissed: 'bg-muted text-muted-foreground ring-border',
		waiting:
			'bg-amber-400/15 text-amber-800 ring-amber-500/30 dark:bg-amber-300/15 dark:text-amber-200 dark:ring-amber-300/25',
		running:
			'bg-sky-500/10 text-sky-700 ring-sky-500/25 dark:bg-sky-400/15 dark:text-sky-300 dark:ring-sky-400/25'
	};

	const text = $derived(TEXT[kind]);
</script>

{#snippet icon(size: string)}
	{#if kind === 'running'}
		<LoaderCircleIcon class="{size} animate-spin motion-reduce:animate-none" aria-hidden="true" />
	{:else if kind === 'success'}
		<CircleCheckIcon class={size} aria-hidden="true" />
	{:else if kind === 'waiting'}
		<CircleAlertIcon class={size} aria-hidden="true" />
	{:else if kind === 'dismissed'}
		<CircleMinusIcon class={size} aria-hidden="true" />
	{:else if kind === 'stopped'}
		<CircleStopIcon class={size} aria-hidden="true" />
	{:else}
		<CircleXIcon class={size} aria-hidden="true" />
	{/if}
{/snippet}

{#if label}
	<span
		class={cn(
			'inline-flex items-center gap-1 rounded-full px-2 text-xs leading-5 font-medium ring-1 ring-inset',
			TONES[kind],
			className
		)}
	>
		{@render icon('size-3.5')}
		{text}
	</span>
{:else}
	<span
		class={cn(
			'flex size-8 shrink-0 items-center justify-center rounded-lg ring-1 ring-inset',
			TONES[kind],
			className
		)}
		title={text}
	>
		{@render icon('size-4')}
		<span class="sr-only">{text}</span>
	</span>
{/if}
