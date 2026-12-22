<script lang="ts">
	import * as DropdownMenu from '$lib/components/ui/dropdown-menu/index.js';
	import { NO_PROJECT_TITLE, type CodingConversation } from '$lib/coding-environments.js';

	/**
	 * Where a coding task runs, as plain rows inside the conversation menu. No icons:
	 * in that menu an icon marks a row that does something.
	 */
	let {
		coding,
		environmentName = null
	}: {
		coding: CodingConversation;
		environmentName?: string | null;
	} = $props();

	const uid = $props.id();

	type Row = {
		label: string;
		value: string | null;
		mono?: boolean;
		/** Extra context for the tooltip and screen readers. */
		hint?: string;
	};

	const worktree = $derived(coding.workspaceMode === 'worktree');

	const rows = $derived.by(() => {
		const all: Row[] = [
			{
				label: 'Project',
				value: coding.projectTitle,
				hint:
					coding.projectTitle === NO_PROJECT_TITLE
						? 'Works in an empty folder of its own'
						: undefined
			},
			{
				label: 'Checkout',
				value: worktree ? 'Own worktree' : 'Project folder',
				hint: worktree
					? 'Works on its own copy of the project'
					: 'Works directly in the project folder'
			},
			// The task's own branch has a copy row of its own; the base shows only while there is none.
			{ label: 'Base branch', value: coding.branch ? null : coding.baseBranch, mono: true },
			{ label: 'Environment', value: environmentName }
		];
		return all.filter((row) => !!row.value);
	});
</script>

<DropdownMenu.Group aria-labelledby="{uid}-workspace" class="pb-1.5">
	<DropdownMenu.Label
		id="{uid}-workspace"
		class="px-3 pt-2 pb-1 text-xs font-medium text-muted-foreground"
	>
		Workspace
	</DropdownMenu.Label>
	<dl
		class="grid cursor-default grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 px-3 text-[13px] leading-5"
	>
		{#each rows as row (row.label)}
			<dt class="text-muted-foreground">{row.label}</dt>
			<dd
				class="truncate text-right text-foreground {row.mono ? 'font-mono' : ''}"
				title={row.hint ? `${row.value}: ${row.hint}` : row.value}
			>
				{row.value}{#if row.hint}<span class="sr-only">: {row.hint}</span>{/if}
			</dd>
		{/each}
	</dl>
</DropdownMenu.Group>
