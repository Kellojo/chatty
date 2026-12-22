<script lang="ts">
	import type { CodingConversation } from '$lib/coding-environments.js';
	import { CODING_STATUS_STYLE, WAITING_HINT } from '$lib/coding-status.js';
	import CodingRunTimer from './CodingRunTimer.svelte';
	import WaitingMark from './WaitingMark.svelte';

	/** A coding task's state in the chat header: the run timer while it works, else a mark and a word. */
	let { coding, class: className = '' }: { coding: CodingConversation; class?: string } = $props();

	const status = $derived(CODING_STATUS_STYLE[coding.status] ?? CODING_STATUS_STYLE.idle);
	/** A working task shows how long its run has been going instead of a label. */
	const runStartedAt = $derived(
		coding.status === 'running' || coding.status === 'starting' ? coding.runStartedAt : null
	);
</script>

{#if runStartedAt}
	<CodingRunTimer startedAt={runStartedAt} class="text-muted-foreground {className}" />
{:else if coding.status !== 'idle'}
	<!-- Idle is the resting state and shows nothing. -->
	<span
		class="inline-flex shrink-0 items-center gap-1.5 text-xs {status.tone} {className}"
		title={coding.lastError ?? (coding.status === 'waiting' ? WAITING_HINT : undefined)}
	>
		{#if coding.status === 'waiting'}
			<!-- The sidebar's waiting mark, so the state reads the same everywhere. -->
			<WaitingMark />
		{:else}
			<span class="size-1.5 rounded-full motion-reduce:animate-none {status.dot}" aria-hidden="true"
			></span>
		{/if}
		{status.label}
		{#if coding.status === 'waiting'}
			<!-- The tooltip's hint, for screen readers too. -->
			<span class="sr-only">: {WAITING_HINT}</span>
		{/if}
	</span>
{/if}
