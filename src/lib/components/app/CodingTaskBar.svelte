<script lang="ts">
	import { Button } from '$lib/components/ui/button/index.js';
	import GitPullRequestCreateIcon from '@lucide/svelte/icons/git-pull-request-create';
	import { canCreatePullRequest, pullRequestNumber } from '$lib/coding-task-details.js';
	import type { CodingConversation } from '$lib/coding-environments.js';
	import type { CodingBrowserActivity } from '$lib/coding-preview.js';
	import { CODING_PR_STATE_STYLE } from '$lib/coding-status.js';
	import PullRequestIcon from './PullRequestIcon.svelte';
	import CodingStatusLabel from './CodingStatusLabel.svelte';
	import DiffStat from './DiffStat.svelte';
	import Lazy from './Lazy.svelte';

	let {
		coding,
		oncreatepr,
		settingsOpen = $bindable(false),
		previewOpen = $bindable(false),
		diffOpen = $bindable(false),
		hidePrOnPhone = false,
		onfailure,
		browserActivity = null
	}: {
		coding: CodingConversation;
		/** Asks the agent to commit, push and open a pull request. */
		oncreatepr?: () => void;
		/** The model/permissions dialog; bindable so the title menu can open it. */
		settingsOpen?: boolean;
		/** The browser preview; bindable so the title menu can open it. */
		previewOpen?: boolean;
		/** The changed files; bindable so the title menu can open them on phones. */
		diffOpen?: boolean;
		/** Phones: leave the pull request to the title menu, when the title needs the room. */
		hidePrOnPhone?: boolean;
		/** Shows why the last run failed. */
		onfailure?: () => void;
		/** The agent's browser use in its current run; opens the preview's picture-in-picture. */
		browserActivity?: CodingBrowserActivity | null;
	} = $props();

	const canCreatePr = $derived(!!oncreatepr && canCreatePullRequest(coding));

	/** Browser tabs live on the T3 thread, so there is nothing to show before it exists. */
	const hasThread = $derived(!!coding.threadId && !!coding.environmentId);
	const hasChanges = $derived(
		!!coding.diff && (coding.diff.insertions > 0 || coding.diff.deletions > 0)
	);
</script>

<!-- What changes while the task runs: its state, how big the work is and the PR. Everything
     else is in the title's menu. On phones the state and the changes sit under the title. -->
<div class="ml-auto flex shrink-0 items-center gap-2 text-sm">
	<div class="flex items-center gap-2 max-sm:hidden">
		{#if coding.status === 'failed' && coding.lastError && onfailure}
			<button
				type="button"
				class="cursor-pointer rounded-lg px-1.5 py-1 hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
				aria-label="Failed, show details"
				onclick={onfailure}
			>
				<CodingStatusLabel {coding} class="text-[13px]" />
			</button>
		{:else}
			<CodingStatusLabel {coding} class="text-[13px]" />
		{/if}
		{#if hasThread && hasChanges}
			<button
				type="button"
				class="shrink-0 cursor-pointer rounded-lg px-1.5 py-1 underline decoration-muted-foreground/60 decoration-dotted underline-offset-4 hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
				title="Show the changed files"
				aria-label="Show the changed files"
				onclick={() => (diffOpen = true)}
			>
				<DiffStat diff={coding.diff} />
			</button>
		{:else}
			<DiffStat diff={coding.diff} />
		{/if}
	</div>
	{#if coding.prUrl}
		{@const number = pullRequestNumber(coding.prUrl)}
		{@const prState = coding.prState ? CODING_PR_STATE_STYLE[coding.prState].label : null}
		<Button
			href={coding.prUrl}
			target="_blank"
			rel="noopener noreferrer"
			variant="outline"
			size="sm"
			class={hidePrOnPhone ? 'max-sm:hidden' : ''}
			aria-label="Open pull request {number ?? ''}{prState ? ` (${prState.toLowerCase()})` : ''}"
			title={number
				? `Open pull request ${number}${prState ? ` (${prState.toLowerCase()})` : ''}`
				: prState
					? `Open pull request (${prState.toLowerCase()})`
					: 'Open pull request'}
		>
			<!-- The words go first when space is short; the number and the tinted icon stay. -->
			<PullRequestIcon state={coding.prState} />
			{#if number}
				<span><span class="max-lg:hidden">PR </span>{number}</span>
			{:else}
				<span class="max-sm:hidden">Pull request</span>
			{/if}
			{#if prState}
				<span class="text-muted-foreground max-lg:hidden">· {prState}</span>
			{/if}
		</Button>
	{:else if canCreatePr}
		<!-- Offered only once the agent is free; a disabled button mid-run is just noise.
		     On phones it is in the title's menu. -->
		<Button
			variant="outline"
			size="sm"
			class="max-sm:hidden"
			title="Ask the agent to commit, push and open a pull request"
			aria-label="Create pull request"
			onclick={() => oncreatepr?.()}
		>
			<GitPullRequestCreateIcon />
			Create PR
		</Button>
	{/if}
</div>

{#if hasThread}
	<Lazy when load={() => import('./CodingBrowserPreview.svelte')}>
		{#snippet children(CodingBrowserPreview)}
			<CodingBrowserPreview
				conversationId={coding.conversationId}
				bind:open={previewOpen}
				activity={browserActivity}
			/>
		{/snippet}
	</Lazy>
	<Lazy when={diffOpen} load={() => import('./CodingDiffDialog.svelte')}>
		{#snippet children(CodingDiffDialog)}
			<CodingDiffDialog conversationId={coding.conversationId} bind:open={diffOpen} />
		{/snippet}
	</Lazy>
{/if}
{#if coding.environmentId}
	<Lazy when={settingsOpen} load={() => import('./CodingTaskSettingsDialog.svelte')}>
		{#snippet children(CodingTaskSettingsDialog)}
			<CodingTaskSettingsDialog {coding} bind:open={settingsOpen} />
		{/snippet}
	</Lazy>
{/if}
