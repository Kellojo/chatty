<script lang="ts">
	import * as Select from '$lib/components/ui/select/index.js';
	import { MediaQuery } from 'svelte/reactivity';
	import { Button } from '$lib/components/ui/button/index.js';
	import FolderIcon from '@lucide/svelte/icons/folder';
	import FolderOpenIcon from '@lucide/svelte/icons/folder-open';
	import FolderPlusIcon from '@lucide/svelte/icons/folder-plus';
	import FolderXIcon from '@lucide/svelte/icons/folder-x';
	import GitBranchIcon from '@lucide/svelte/icons/git-branch';
	import LoaderCircleIcon from '@lucide/svelte/icons/loader-circle';
	import MessageSquareDashedIcon from '@lucide/svelte/icons/message-square-dashed';
	import RefreshCwIcon from '@lucide/svelte/icons/refresh-cw';
	import SearchIcon from '@lucide/svelte/icons/search';
	import ServerIcon from '@lucide/svelte/icons/server';
	import ServerOffIcon from '@lucide/svelte/icons/server-off';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import GithubIcon from './GithubIcon.svelte';
	import { AUTONOMY_ICONS, FULL_ACCESS_TONE } from './coding-icons.js';
	import Lazy from './Lazy.svelte';
	import type { NewProjectMode } from './new-project.js';
	import {
		AUTONOMY_OPTIONS,
		LOCAL_CHECKOUT,
		type CodingTaskState
	} from '$lib/state/coding-task.svelte.js';
	import type { CodingAutonomy } from '$lib/coding-environments.js';

	let {
		state: task,
		disabled = false,
		oncreated
	}: {
		state: CodingTaskState;
		disabled?: boolean;
		/** Called once a newly created or cloned project is selected. */
		oncreated?: () => void;
	} = $props();

	// Select values for the project menu's actions. T3 project ids are UUIDs, so
	// these never collide; the getter binding below keeps them from becoming the selection.
	const NEW_PROJECT = ':new';
	const CLONE_PROJECT = ':clone';
	const OPEN_FOLDER = ':folder';
	// Project and branch lists longer than this get a search box at the top.
	const SEARCH_THRESHOLD = 7;

	let dialogOpen = $state(false);
	let dialogMode = $state<NewProjectMode>('clone');
	let projectQuery = $state('');
	let branchQuery = $state('');
	const uid = $props.id();
	const projectListboxId = `${uid}-projects`;
	const branchListboxId = `${uid}-branches`;
	let searchEl = $state<HTMLInputElement | null>(null);

	// On a phone a list pinned to open straight down from its chip runs off the screen
	// (the project/branch lists past the right edge, the permissions list past the left):
	// let it shift (and flip) there.
	const narrow = new MediaQuery('(max-width: 639px)');
	// Focusing the search box on a touch screen pops the keyboard over the list just opened.
	const finePointer = new MediaQuery('(pointer: fine)');
	function focusSearch() {
		if (finePointer.current) requestAnimationFrame(() => searchEl?.focus());
	}

	// Filled like the model picker inside the input, so they read as its settings
	// rather than as more suggestion pills (which are outlined). No fixed width cap:
	// project and branch share whatever the row has left and truncate only when it runs out.
	const chip =
		'relative h-8 min-w-0 gap-1.5 rounded-full max-sm:before:absolute max-sm:before:inset-x-0 max-sm:before:-inset-y-1.5 border-transparent bg-input/40 px-3 text-sm text-muted-foreground shadow-none hover:bg-input/70 hover:text-foreground data-[state=open]:bg-input/70 data-[state=open]:text-foreground dark:bg-input/30 dark:hover:bg-input/60 max-sm:px-2 max-sm:[&>svg:last-child]:hidden [&>svg]:text-muted-foreground [&>svg:last-child]:size-3.5';

	// Project and branch take what's left of the row. On phones they split it, the project a
	// little more since branch names are already shortened. Wider up they keep their natural
	// width and truncate only once the row runs out. The phone minimum is sized so an
	// environment chip, both of these and the icon-only permissions chip fit one row;
	// otherwise the permissions icon wraps onto a line of its own. The smallest phones (320px)
	// need tighter minimums for that, and drop the environment and project icons to fit the names.
	const flexChip =
		'min-w-24 max-sm:min-w-20 max-[22.5rem]:min-w-17 max-sm:basis-0 max-sm:justify-start';

	const AutonomyIcon = $derived(AUTONOMY_ICONS[task.autonomy]);
	// Same look as a chip, minus the hover/open affordances (for non-interactive states).
	const staticChip =
		'inline-flex h-9 min-w-0 cursor-default items-center gap-1.5 rounded-full bg-input/40 px-3 text-sm text-muted-foreground dark:bg-input/30 max-sm:px-2 [&>svg]:text-muted-foreground';
	const warnFullAccess = `${FULL_ACCESS_TONE} [&>svg]:text-current!`;
	// On the chip only the icon turns amber, so the row doesn't read as an error.
	const warnIconOnly =
		'ring-1 ring-amber-500/40 [&>svg:first-child]:text-amber-600! dark:[&>svg:first-child]:text-amber-400!';

	// "No project" is listed on its own above the projects.
	const projects = $derived(task.options?.projects.filter((p) => !p.scratch) ?? []);
	const noProject = $derived(task.options?.projects.find((p) => p.scratch) ?? null);
	const filteredProjects = $derived.by(() => {
		const q = projectQuery.trim().toLowerCase();
		return q ? projects.filter((p) => p.title.toLowerCase().includes(q)) : projects;
	});

	const filteredBranches = $derived.by(() => {
		const q = branchQuery.trim().toLowerCase();
		return q ? task.branchList.filter((b) => b.name.toLowerCase().includes(q)) : task.branchList;
	});

	/**
	 * Shortens long branch names, preferring to cut at a `/` or `-` boundary
	 * and keeping the end, which is usually the most specific part
	 * (`feat/t3-coding-environments` → `feat/…environments`).
	 */
	function shortBranch(name: string, max = 18): string {
		if (name.length <= max) return name;
		const slash = name.indexOf('/');
		const head = slash > 0 && slash < max / 2 ? name.slice(0, slash + 1) : '';
		// Longest run of whole trailing segments that fits after the head.
		const parts = name.slice(head.length).split(/(?<=[-/_])/);
		let tail = '';
		for (let i = parts.length - 1; i >= 0; i--) {
			if (head.length + 1 + parts[i].length + tail.length > max) break;
			tail = parts[i] + tail;
		}
		if (tail) return `${head}…${tail}`;
		const last = parts[parts.length - 1];
		if (last.length <= max) return `…${last}`;
		return `${name.slice(0, max - 1)}…`;
	}

	const branchLabel = $derived(
		task.branchValue === LOCAL_CHECKOUT ? 'Project checkout' : task.branchValue || 'Branch'
	);

	function openDialog(mode: NewProjectMode) {
		dialogMode = mode;
		dialogOpen = true;
	}

	function onProjectChange(value: string) {
		projectQuery = '';
		if (value === NEW_PROJECT) return openDialog('empty');
		if (value === CLONE_PROJECT) return openDialog('clone');
		if (value === OPEN_FOLDER) return openDialog('folder');
		if (value !== task.projectId) void task.selectProject(value);
	}

	// Let typing go into the search box, but keep arrows/Enter/Escape for list navigation.
	function searchKeydown(e: KeyboardEvent) {
		if (!['ArrowDown', 'ArrowUp', 'Enter', 'Escape', 'Tab'].includes(e.key)) e.stopPropagation();
	}
</script>

{#snippet searchBox(
	value: string,
	onchange: (v: string) => void,
	placeholder: string,
	listboxId: string
)}
	<div class="sticky top-0 z-10 border-b bg-popover/95 p-1 backdrop-blur-sm">
		<div class="relative">
			<SearchIcon
				class="pointer-events-none absolute top-1/2 left-2 size-4 -translate-y-1/2 text-muted-foreground"
			/>
			<input
				bind:this={searchEl}
				type="text"
				aria-controls={listboxId}
				{value}
				{placeholder}
				aria-label={placeholder.replace('…', '')}
				class="h-8 w-full rounded-3xl border border-transparent bg-input/50 pr-2 pl-8 text-sm outline-none placeholder:text-muted-foreground focus:border-ring focus:ring-2 focus:ring-ring/30"
				oninput={(e) => onchange(e.currentTarget.value)}
				onclick={(e) => e.stopPropagation()}
				onkeydown={searchKeydown}
			/>
		</div>
	</div>
{/snippet}

{#snippet environmentPicker()}
	{#if task.environments.length > 1}
		<Select.Root
			type="single"
			value={task.environmentId}
			onValueChange={(v) => void task.selectEnvironment(v)}
		>
			<Select.Trigger
				class={[chip, 'max-w-40 shrink-0 max-sm:max-w-28 max-[22.5rem]:max-w-21']}
				{disabled}
				aria-label="Environment: {task.environment?.name ?? 'none'}"
				title="Where the coding agent runs"
			>
				<ServerIcon class="size-4 max-[22.5rem]:hidden" />
				<span class="truncate text-foreground">{task.environment?.name ?? 'Environment'}</span>
			</Select.Trigger>
			<Select.Content>
				<Select.Group>
					<Select.Label>Run on</Select.Label>
					{#each task.environments as env (env.id)}
						<Select.Item value={env.id}>{env.name}</Select.Item>
					{/each}
				</Select.Group>
			</Select.Content>
		</Select.Root>
	{/if}
{/snippet}

<div class="flex max-w-full min-w-0 flex-col gap-2">
	{#if task.optionsError}
		{#if task.environments.length > 1}<div>{@render environmentPicker()}</div>{/if}
		<!-- Calm card rather than a red banner: an offline machine is a state, not a crash. -->
		<div class="flex items-center gap-3 rounded-2xl border bg-muted/30 p-3" role="alert">
			<div
				class="flex size-9 shrink-0 items-center justify-center rounded-full bg-destructive/10 text-destructive"
				aria-hidden="true"
			>
				<ServerOffIcon class="size-4" />
			</div>
			<div class="min-w-0 flex-1">
				<p class="text-sm font-medium">
					Can't reach {task.environment?.name ?? 'the coding environment'}
				</p>
				<p class="text-xs text-muted-foreground">
					Check that the machine is online and T3 Code is running.
				</p>
				<p
					class="mt-0.5 truncate font-mono text-[11px] text-muted-foreground/70"
					title={task.optionsError}
				>
					{task.optionsError}
				</p>
			</div>
			<Button
				variant="outline"
				size="sm"
				class="shrink-0 rounded-full"
				onclick={() => void task.selectEnvironment(task.environmentId, { refresh: true })}
			>
				<RefreshCwIcon class="size-3.5" />
				Retry
			</Button>
		</div>
	{:else}
		{#if task.offline}
			<!-- Icon in line with the chips' icons below (they're padded px-3, px-2 on phones). -->
			<div
				class="flex items-start gap-2 pl-3 text-sm text-muted-foreground max-sm:pl-2"
				role="status"
			>
				<ServerOffIcon class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
				<span class="min-w-0 flex-1 py-0.5" title={task.offlineError ?? undefined}>
					<span class="text-foreground"
						>Can't reach {task.environment?.name ?? 'the environment'}.</span
					>
					Tasks are saved as drafts and start when it's back.
				</span>
				<Button
					variant="ghost"
					size="sm"
					class="-my-0.5 h-7 shrink-0 rounded-full px-2.5 max-sm:size-9 max-sm:px-0"
					aria-label="Retry connecting"
					{disabled}
					onclick={() => void task.selectEnvironment(task.environmentId, { refresh: true })}
				>
					<RefreshCwIcon class="size-3.5" />
					<span class="max-sm:hidden">Retry</span>
				</Button>
			</div>
		{/if}
		<div
			class="flex flex-wrap items-center gap-2 sm:flex-nowrap"
			role="group"
			aria-label="Coding task options"
		>
			{@render environmentPicker()}

			{#if task.optionsLoading || !task.options}
				<div class="contents">
					<span class="sr-only" role="status"
						>Connecting to {task.environment?.name ?? 'environment'}…</span
					>
					<!-- Placeholder chips at their usual size so nothing shifts once options load. -->
					<span
						class="{staticChip} w-24 animate-pulse max-sm:w-20 max-sm:grow-[4]"
						aria-hidden="true"
					></span>
					<span
						class="{staticChip} w-40 animate-pulse max-sm:w-20 max-sm:grow-[3]"
						aria-hidden="true"
					></span>
					<span
						class="{staticChip} ml-auto w-28 animate-pulse max-sm:w-9 max-sm:shrink-0"
						aria-hidden="true"
					></span>
				</div>
			{:else}
				<Select.Root
					type="single"
					bind:value={() => task.projectId, onProjectChange}
					onOpenChange={(open) => {
						projectQuery = '';
						// After bits-ui moves focus into the list, so typing filters instead of jumping.
						if (open) focusSearch();
					}}
				>
					<Select.Trigger
						class={[chip, task.project?.scratch ? 'min-w-20' : [flexChip, 'max-sm:grow-[4]']]}
						{disabled}
						aria-label="Project: {task.project?.title ?? 'none'}"
						title="{task.project?.title ?? 'Project'} · switch or add a project"
					>
						{#if task.project?.scratch}
							<MessageSquareDashedIcon class="size-4" />
						{:else}
							<FolderIcon class="size-4 max-[22.5rem]:hidden" />
						{/if}
						<span class="truncate text-foreground">
							{task.project?.title ?? 'Project'}
						</span>
					</Select.Trigger>
					<Select.Content
						side="bottom"
						align="start"
						avoidCollisions={narrow.current}
						id={projectListboxId}
						class="max-h-[min(26rem,var(--bits-select-content-available-height))] min-w-[max(16rem,var(--bits-select-anchor-width))]"
					>
						{#if projects.length > SEARCH_THRESHOLD}
							{@render searchBox(
								projectQuery,
								(v) => (projectQuery = v),
								'Search projects…',
								projectListboxId
							)}
						{/if}
						{#if noProject && !projectQuery.trim()}
							<Select.Group>
								<Select.Item value={noProject.id} label={noProject.title}>
									<MessageSquareDashedIcon class="size-4 self-start text-muted-foreground" />
									<span class="flex flex-col">
										<span>{noProject.title}</span>
										<span class="text-xs text-muted-foreground">Works in a new empty folder</span>
									</span>
								</Select.Item>
							</Select.Group>
							{#if projects.length > 0}<Select.Separator />{/if}
						{/if}
						<Select.Group>
							{#if projects.length > 0}<Select.Label>Projects</Select.Label>{/if}
							{#each filteredProjects as p (p.id)}
								<Select.Item value={p.id} label={p.title}>
									<span class="truncate">{p.title}</span>
									{#if !p.isGitRepo}
										<span class="text-xs text-muted-foreground">no git</span>
									{/if}
								</Select.Item>
							{:else}
								{#if projectQuery.trim()}
									<div class="px-3 py-4 text-center text-sm text-muted-foreground">
										No projects match “{projectQuery}”.
									</div>
								{/if}
							{/each}
						</Select.Group>
						<!-- Pinned so the actions stay reachable when the list scrolls. Adding a
						     project needs the environment, so not while it's offline. -->
						{#if !task.offline}
							<div class="sticky bottom-0 -mb-1 bg-popover pb-1">
								<Select.Separator />
								<Select.Group>
									<Select.Label>Add a project</Select.Label>
									<Select.Item value={CLONE_PROJECT} label="Clone repository">
										<GithubIcon class="size-4 text-muted-foreground" />
										Clone repository…
									</Select.Item>
									<Select.Item value={OPEN_FOLDER} label="Open folder">
										<FolderOpenIcon class="size-4 text-muted-foreground" />
										Open folder…
									</Select.Item>
									<Select.Item value={NEW_PROJECT} label="New empty project">
										<FolderPlusIcon class="size-4 text-muted-foreground" />
										New empty project…
									</Select.Item>
								</Select.Group>
							</div>
						{/if}
					</Select.Content>
				</Select.Root>

				{#if task.project?.scratch}
					<!-- Left out on phones, where it would push the permissions chip onto a second
					     row; the project menu says the same under "No project". -->
					<span
						class="{staticChip} max-sm:hidden"
						title="Without a project, the agent works in a new empty folder of its own"
					>
						<FolderPlusIcon class="size-4" />
						<span class="truncate">New empty folder</span>
					</span>
				{:else if task.project}
					{#if task.branchesLoading}
						<span class="{staticChip} {flexChip} opacity-70 max-sm:grow-[3]" role="status">
							<LoaderCircleIcon class="size-4 animate-spin" />
							<span class="truncate">Loading branches…</span>
						</span>
					{:else if task.isRepo}
						<Select.Root
							type="single"
							value={task.branchValue}
							onValueChange={(v) => task.setBranch(v)}
							onOpenChange={(open) => {
								branchQuery = '';
								if (!open) return;
								focusSearch();
								// Picks up branches created since the list was loaded.
								if (!task.branchesError) void task.refreshBranches();
							}}
						>
							<Select.Trigger
								class={[chip, flexChip, 'max-sm:grow-[3] max-[22.5rem]:min-w-18']}
								{disabled}
								aria-label={task.branchValue === LOCAL_CHECKOUT
									? 'Project checkout, no worktree'
									: `from ${task.branchValue}, in a new worktree`}
								title={task.branchValue === LOCAL_CHECKOUT
									? 'Works directly in the project checkout'
									: `Works in a new worktree branched from ${task.branchValue}`}
							>
								<GitBranchIcon class="size-4" />
								{#if task.branchValue !== LOCAL_CHECKOUT}
									<!-- Left out when an environment chip shares the row; the icon still marks it. -->
									{#if task.environments.length <= 1}<span class="max-sm:hidden">from</span>{/if}
								{/if}
								<!-- Shorter on phones so all chips fit on one row. -->
								<!-- Very long names keep their (most specific) tail; CSS truncation handles the rest. -->
								<span class="truncate text-foreground max-sm:hidden"
									>{shortBranch(branchLabel, task.environments.length > 1 ? 18 : 26)}</span
								>
								<span class="truncate text-foreground sm:hidden"
									>{shortBranch(branchLabel, 15)}</span
								>
							</Select.Trigger>
							<Select.Content
								side="bottom"
								align="start"
								avoidCollisions={narrow.current}
								id={branchListboxId}
								class="max-h-[min(24rem,var(--bits-select-content-available-height))] min-w-[max(18rem,var(--bits-select-anchor-width))]"
							>
								{#if task.branchList.length > SEARCH_THRESHOLD}
									{@render searchBox(
										branchQuery,
										(v) => (branchQuery = v),
										'Search branches…',
										branchListboxId
									)}
								{/if}
								{#if !branchQuery.trim()}
									<Select.Group>
										<Select.Label>Without a worktree</Select.Label>
										<Select.Item value={LOCAL_CHECKOUT} label="Project checkout">
											<span class="flex flex-col">
												<span>Project checkout</span>
												<span class="text-xs text-muted-foreground"
													>Works directly in the project folder</span
												>
											</span>
										</Select.Item>
									</Select.Group>
									<Select.Separator />
								{/if}
								<Select.Group>
									<Select.Label>New worktree from</Select.Label>
									{#each filteredBranches as b (b.name)}
										<Select.Item value={b.name} label={b.name}>
											<span class="min-w-0 flex-1 truncate">{b.name}</span>
											{#if b.isDefault}
												<span class="shrink-0 pr-6 pl-3 text-xs text-muted-foreground">default</span
												>
											{:else if b.current}
												<span class="shrink-0 pr-6 pl-3 text-xs text-muted-foreground"
													>checked out</span
												>
											{/if}
										</Select.Item>
									{:else}
										<div class="px-3 py-4 text-center text-sm text-muted-foreground">
											No branches match “{branchQuery}”.
										</div>
									{/each}
								</Select.Group>
							</Select.Content>
						</Select.Root>
					{:else}
						<span
							class={staticChip}
							title="This project isn't a git repository, so the agent edits its folder directly"
						>
							<FolderXIcon class="size-4" />
							<!-- Icon only on phones, so the project name gets the room. -->
							<span class="truncate max-sm:sr-only">No git · edits in place</span>
						</span>
					{/if}
					{#if task.branchesError && !task.branchesLoading}
						<span role="alert" class="contents">
							<Button
								variant="ghost"
								size="sm"
								class="h-8 shrink-0 rounded-full px-3 text-destructive hover:text-destructive"
								{disabled}
								title={task.branchesError}
								aria-label="Couldn't load branches: {task.branchesError}. Retry"
								onclick={() => void task.refreshBranches()}
							>
								<TriangleAlertIcon class="size-4" />
								<span class="max-sm:hidden">Couldn't load branches ·</span>
								Retry
							</Button>
						</span>
					{/if}
				{/if}

				<Select.Root
					type="single"
					value={task.autonomy}
					onValueChange={(v) => task.setAutonomy(v as CodingAutonomy)}
				>
					<Select.Trigger
						class={[
							chip,
							'ml-auto shrink-0 max-sm:w-9 max-sm:justify-center max-sm:before:-inset-x-1',
							task.autonomy === 'full-access' && warnIconOnly
						]}
						{disabled}
						aria-label="Permissions: {task.autonomyOption.label}"
						title={task.autonomy === task.defaultAutonomy
							? `Permissions: ${task.autonomyOption.hint} · default on ${task.environment?.name ?? 'the environment'}`
							: `Permissions: ${task.autonomyOption.hint}`}
					>
						<AutonomyIcon class="size-4" />
						<!-- Short label (full one in the menu and title), icon only on phones,
						     so project and branch get the row. -->
						<span class="text-foreground max-sm:hidden">{task.autonomyOption.short}</span>
					</Select.Trigger>
					<Select.Content
						side="bottom"
						align="end"
						avoidCollisions={narrow.current}
						class="w-[min(20rem,calc(100vw-2rem))]"
					>
						<Select.Group>
							<Select.Label>Permissions</Select.Label>
							{#each AUTONOMY_OPTIONS as a (a.value)}
								{@const Icon = AUTONOMY_ICONS[a.value]}
								<Select.Item
									value={a.value}
									label={a.label}
									class={a.value === 'full-access' ? warnFullAccess : undefined}
								>
									<Icon
										class={[
											'size-4 self-start',
											a.value === 'full-access' ? 'text-current' : 'text-muted-foreground'
										]}
									/>
									<span class="flex flex-col whitespace-normal">
										<span class="flex items-center gap-2">
											{a.label}
											{#if a.value === task.defaultAutonomy}
												<span
													class="rounded border border-border px-1 text-[11px] font-medium text-muted-foreground"
													title="Default set on {task.environment?.name ?? 'the environment'}"
													>Default</span
												>
											{/if}
										</span>
										<span class="text-xs text-muted-foreground">{a.hint}</span>
									</span>
								</Select.Item>
							{/each}
						</Select.Group>
					</Select.Content>
				</Select.Root>
			{/if}
		</div>
	{/if}
</div>

{#if task.environmentId}
	<Lazy when={dialogOpen} load={() => import('./NewProjectDialog.svelte')}>
		{#snippet children(NewProjectDialog)}
			<NewProjectDialog
				bind:open={dialogOpen}
				bind:mode={dialogMode}
				environmentId={task.environmentId}
				environmentName={task.environment?.name ?? 'the environment'}
				oncreated={async (projectId) => {
					await task.reloadAndSelect(projectId);
					oncreated?.();
				}}
			/>
		{/snippet}
	</Lazy>
{/if}
