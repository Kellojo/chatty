<script lang="ts" module>
	/** How full the model's context is after the latest reply that measured it. */
	export interface ContextUsage {
		tokens: number;
		/** The model's context window; null when it isn't known. */
		length: number | null;
		/** The model that produced the reply. */
		modelId: string;
	}
</script>

<script lang="ts">
	import { onMount, type Snippet } from 'svelte';
	import { goto, invalidateAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { toast } from 'svelte-sonner';
	import * as DropdownMenu from '$lib/components/ui/dropdown-menu/index.js';
	import * as Dialog from '$lib/components/ui/dialog/index.js';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Input } from '$lib/components/ui/input/index.js';
	import type { Conversation, PrivateDataStatus } from '$lib/types.js';
	import { PRIVATE_DATA_OFF } from '$lib/private-data.js';
	import type { CodingConversation } from '$lib/coding-environments.js';
	import CodingTaskDetails from './CodingTaskDetails.svelte';
	import CodingSettingsMenuItem from './CodingSettingsMenuItem.svelte';
	import CopyBranchMenuItem from './CopyBranchMenuItem.svelte';
	import DiffStat from './DiffStat.svelte';
	import PullRequestIcon from './PullRequestIcon.svelte';
	import Lazy from './Lazy.svelte';
	import SnoozeMenuItems from './SnoozeMenuItems.svelte';
	import { markedUnread, setConversationRead } from './marked-unread.svelte.js';
	import { getSidebarState } from './sidebar-state.svelte.js';
	import { registerCommands, type PaletteCommand } from '$lib/state/commands.js';
	import { isSnoozed, snoozeOptions } from '$lib/snooze.js';
	import { snoozeConversation, wakeConversation } from '$lib/snooze-actions.js';
	import AlarmClockIcon from '@lucide/svelte/icons/alarm-clock';
	import AlarmClockOffIcon from '@lucide/svelte/icons/alarm-clock-off';
	import CalendarClockIcon from '@lucide/svelte/icons/calendar-clock';
	import { page } from '$app/state';
	import { MediaQuery } from 'svelte/reactivity';
	import MailIcon from '@lucide/svelte/icons/mail';
	import MailOpenIcon from '@lucide/svelte/icons/mail-open';
	import BoxIcon from '@lucide/svelte/icons/box';
	import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
	import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
	import FileDiffIcon from '@lucide/svelte/icons/file-diff';
	import SquareTerminalIcon from '@lucide/svelte/icons/square-terminal';
	import GitPullRequestCreateIcon from '@lucide/svelte/icons/git-pull-request-create';
	import AppWindowIcon from '@lucide/svelte/icons/app-window';
	import LayoutDashboardIcon from '@lucide/svelte/icons/layout-dashboard';
	import SlidersHorizontalIcon from '@lucide/svelte/icons/sliders-horizontal';
	import PencilIcon from '@lucide/svelte/icons/pencil';
	import BotIcon from '@lucide/svelte/icons/bot';
	import PinIcon from '@lucide/svelte/icons/pin';
	import PinOffIcon from '@lucide/svelte/icons/pin-off';
	import ArchiveIcon from '@lucide/svelte/icons/archive';
	import ArchiveRestoreIcon from '@lucide/svelte/icons/archive-restore';
	import Trash2Icon from '@lucide/svelte/icons/trash-2';
	import DownloadIcon from '@lucide/svelte/icons/download';
	import LockIcon from '@lucide/svelte/icons/lock';
	import LockOpenIcon from '@lucide/svelte/icons/lock-open';
	import { formatCount } from '$lib/formats.js';
	import { pullRequestNumber } from '$lib/coding-task-details.js';
	import { CODING_PR_STATE_STYLE } from '$lib/coding-status.js';

	/**
	 * The header's title, which opens everything about the chat: its actions, its
	 * settings and, for coding tasks, the task's details.
	 */
	let {
		conversation,
		coding = null,
		environmentName = null,
		privateData = PRIVATE_DATA_OFF,
		contextUsage = null,
		open = $bindable(false),
		subtitle,
		modelName = null,
		onupdated,
		onhandoff,
		oncreatepr,
		onchanges,
		onmodel,
		onsettings,
		onpreview,
		oncanvas
	}: {
		conversation: Conversation;
		coding?: CodingConversation | null;
		environmentName?: string | null;
		/** The app shell's private-data switches: the privacy items follow them. */
		privateData?: PrivateDataStatus;
		/** Shown as a read-only meter in the menu. */
		contextUsage?: ContextUsage | null;
		/** Whether the menu is showing; bindable so the header can open it. */
		open?: boolean;
		/** Phones: a second line under the title (model, or the task's state and changes). */
		subtitle?: Snippet;
		/** The chat's model, named next to "Change model…". */
		modelName?: string | null;
		onupdated: (c: Conversation) => void;
		/** Hands the chat off to a coding agent. */
		onhandoff?: () => void;
		/** Shown on phones, where the header has no room for the button. */
		oncreatepr?: () => void;
		/** Phones: opens the changed files, a button in the header on wider screens. */
		onchanges?: () => void;
		/** Phones: opens the model list, a picker in the header on wider screens. */
		onmodel?: () => void;
		/** Coding tasks: opens the model and permissions dialog. */
		onsettings?: () => void;
		/** Opens the browser preview (coding tasks, or chats that used the browser). */
		onpreview?: () => void;
		/** A chat without a canvas: opens one (the header shows the Chat | Canvas toggle once it has one). */
		oncanvas?: () => void;
	} = $props();

	const isPhone = new MediaQuery('(max-width: 639px)');

	let renaming = $state(false);
	let renameText = $state('');
	let deleting = $state(false);
	let pickingSnooze = $state(false);
	let confirmingPublic = $state(false);
	let confirmingPrivate = $state(false);
	let savingPrivacy = $state(false);

	// Coding chats run on a T3 machine and can never be private.
	const showPrivacy = $derived(privateData.enabled && !coding && !conversation.coding);
	const isAdmin = $derived((page.data.user as { role?: string } | undefined)?.role === 'admin');

	async function makePublic() {
		confirmingPublic = false;
		savingPrivacy = true;
		try {
			const res = await fetch(`/api/conversations/${conversation.id}`, {
				method: 'PATCH',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ private: false, confirm: true })
			}).catch(() => null);
			if (!res?.ok) {
				const data = (await res?.json().catch(() => null)) as { message?: string } | null;
				toast.error(data?.message ?? 'Failed to make the chat public');
				return;
			}
			const { conversation: updated } = (await res.json()) as { conversation: Conversation };
			onupdated(updated);
			toast.success('This chat is now public');
			await invalidateAll();
		} finally {
			savingPrivacy = false;
		}
	}

	async function madePrivate(updated: Conversation | undefined) {
		confirmingPrivate = false;
		if (updated) onupdated(updated);
		await invalidateAll();
	}

	const settled = $derived(conversation.settledAt !== null);
	const title = $derived(conversation.title || (coding ? 'New task' : 'New chat'));
	const prNumber = $derived(coding?.prUrl ? pullRequestNumber(coding.prUrl) : null);
	const taskError = $derived(coding?.status === 'failed' ? coding.lastError : null);

	/** Whether anything leads the menu above the details, so the separator isn't left alone. */
	const hasChatActions = $derived(
		!!coding ||
			!!onpreview ||
			!!oncanvas ||
			!!onhandoff ||
			!!conversation.agentId ||
			(isPhone.current && !!onmodel)
	);

	/** The model list opens once this menu has closed, or the menu would take focus back from it. */
	let pickModelOnClose = false;
	function onCloseAutoFocus(event: Event) {
		if (!pickModelOnClose) return;
		pickModelOnClose = false;
		event.preventDefault();
		onmodel?.();
	}

	/** Share of the context window in use, 0–100; null when the window isn't known. */
	const contextPercent = $derived(
		contextUsage?.length
			? Math.min(100, Math.round((contextUsage.tokens / contextUsage.length) * 100))
			: null
	);
	const contextTone = $derived(
		contextPercent === null || contextPercent < 75
			? 'bg-foreground/70'
			: contextPercent < 90
				? 'bg-warning'
				: 'bg-destructive'
	);
	/** A word next to the bar once it fills up, so the state doesn't rest on colour alone. */
	const contextNote = $derived(
		contextPercent === null || contextPercent < 75
			? null
			: contextPercent < 90
				? 'Filling up'
				: 'Nearly full'
	);
	const contextNoteTone = $derived(
		contextPercent !== null && contextPercent >= 90 ? 'text-destructive' : 'text-warning-foreground'
	);
	const noun = $derived(coding ? 'task' : 'conversation');
	const sidebar = getSidebarState();

	async function request(path: string, init: RequestInit, failure: string): Promise<boolean> {
		const res = await fetch(`/api/conversations/${conversation.id}${path}`, init).catch(() => null);
		if (!res?.ok) {
			toast.error(failure);
			return false;
		}
		return true;
	}

	async function togglePin() {
		if (await request('/pin', { method: 'POST' }, 'Failed to update pin')) {
			onupdated({ ...conversation, pinned: !conversation.pinned });
			await invalidateAll();
		}
	}

	async function toggleSettled() {
		// Snapshot: `settled` is derived from `conversation`, which `onupdated` flips.
		const wasSettled = settled;
		const ok = await request(
			'/settle',
			{ method: wasSettled ? 'DELETE' : 'POST' },
			wasSettled ? 'Failed to un-settle' : 'Failed to settle'
		);
		if (!ok) return;
		onupdated({
			...conversation,
			settledAt: wasSettled ? null : Date.now(),
			settledReason: wasSettled ? null : 'manual',
			pinned: wasSettled ? conversation.pinned : false,
			snoozedUntil: wasSettled ? conversation.snoozedUntil : null
		});
		toast.success(
			wasSettled
				? `${coding ? 'Task' : 'Conversation'} un-settled`
				: `${coding ? 'Task' : 'Conversation'} settled`
		);
		// A settled chat is done with, so on phones head back to the list.
		if (!wasSettled) sidebar?.showOnPhone();
		await invalidateAll();
	}

	// The open chat reads itself, so it only counts as unread when marked so here
	// or from the sidebar.
	const unread = $derived(
		markedUnread.id === conversation.id &&
			((page.data.unreadIds as string[] | undefined)?.includes(conversation.id) ?? false)
	);

	async function toggleRead() {
		const read = unread;
		if (!(await setConversationRead(conversation.id, read, conversation.id))) {
			toast.error(read ? 'Failed to mark as read' : 'Failed to mark as unread');
			return;
		}
		await invalidateAll();
	}

	async function snoozeChanged(until: number | null) {
		onupdated({
			...conversation,
			snoozedUntil: until,
			pinned: until !== null ? false : conversation.pinned
		});
		await invalidateAll();
	}

	/** Downloads the whole chat as one Markdown file (the server sets the name). */
	function exportConversation() {
		const link = document.createElement('a');
		link.href = `/api/conversations/${conversation.id}/export`;
		link.download = '';
		link.click();
	}

	function openRename() {
		renameText = conversation.title;
		renaming = true;
	}

	async function submitRename(event: SubmitEvent) {
		event.preventDefault();
		const title = renameText.trim();
		renaming = false;
		if (title === conversation.title) return;
		const ok = await request(
			'',
			{
				method: 'PATCH',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ title })
			},
			'Failed to rename'
		);
		if (ok) {
			onupdated({ ...conversation, title });
			await invalidateAll();
		}
	}

	// The same actions in the command palette (Mod+K), read when it opens.
	onMount(() =>
		registerCommands(() => {
			const commands: Omit<PaletteCommand, 'group'>[] = [];
			const add = (command: Omit<PaletteCommand, 'group'>) => commands.push(command);
			if (oncreatepr)
				add({
					id: 'chat:create-pr',
					label: 'Create pull request',
					icon: GitPullRequestCreateIcon,
					run: oncreatepr
				});
			if (onsettings)
				add({
					id: 'chat:coding-settings',
					label: 'Model and permissions',
					icon: SlidersHorizontalIcon,
					run: onsettings
				});
			if (onpreview)
				add({ id: 'chat:preview', label: 'Browser preview', icon: AppWindowIcon, run: onpreview });
			if (oncanvas)
				add({ id: 'chat:canvas', label: 'Open canvas', icon: LayoutDashboardIcon, run: oncanvas });
			if (onhandoff)
				add({
					id: 'chat:handoff',
					label: 'Hand off to coding agent',
					icon: SquareTerminalIcon,
					keywords: ['t3', 'code'],
					run: onhandoff
				});
			const agentId = conversation.agentId;
			if (agentId)
				add({
					id: 'chat:open-agent',
					label: 'Open agent',
					icon: BotIcon,
					run: () => goto(resolve(`/agents/${agentId}`))
				});
			add({
				id: 'chat:settle',
				label: settled ? `Un-settle ${noun}` : `Settle ${noun}`,
				icon: settled ? ArchiveRestoreIcon : ArchiveIcon,
				keywords: ['archive', 'done'],
				run: toggleSettled
			});
			add({
				id: 'chat:read',
				label: unread ? 'Mark as read' : 'Mark as unread',
				icon: unread ? MailOpenIcon : MailIcon,
				searchOnly: true,
				run: toggleRead
			});
			if (!settled) {
				if (isSnoozed(conversation))
					add({
						id: 'chat:wake',
						label: 'Wake now',
						icon: AlarmClockOffIcon,
						keywords: ['unsnooze'],
						run: () => wakeConversation(conversation, snoozeChanged)
					});
				for (const option of snoozeOptions())
					add({
						id: `chat:snooze:${option.label}`,
						label: `Snooze: ${option.label}`,
						hint: option.when,
						icon: AlarmClockIcon,
						keywords: ['remind', 'later'],
						searchOnly: true,
						run: () => snoozeConversation(conversation, option.until, snoozeChanged)
					});
				add({
					id: 'chat:snooze-custom',
					label: 'Snooze until…',
					icon: CalendarClockIcon,
					keywords: ['remind', 'later', 'date'],
					run: () => (pickingSnooze = true)
				});
				add({
					id: 'chat:pin',
					label: conversation.pinned ? `Unpin ${noun}` : `Pin ${noun}`,
					icon: conversation.pinned ? PinOffIcon : PinIcon,
					run: togglePin
				});
			}
			add({
				id: 'chat:rename',
				label: `Rename ${noun}…`,
				icon: PencilIcon,
				keywords: ['title'],
				run: openRename
			});
			if (showPrivacy && conversation.private)
				add({
					id: 'chat:make-public',
					label: 'Make public…',
					icon: LockOpenIcon,
					keywords: ['private'],
					run: () => (confirmingPublic = true)
				});
			else if (showPrivacy && privateData.available)
				add({
					id: 'chat:make-private',
					label: 'Make private…',
					icon: LockIcon,
					run: () => (confirmingPrivate = true)
				});
			add({
				id: 'chat:delete',
				label: `Delete ${noun}…`,
				icon: Trash2Icon,
				keywords: ['remove', 'trash'],
				destructive: true,
				run: () => (deleting = true)
			});
			return commands.map((command) => ({ ...command, group: 'This chat' }));
		})
	);

	async function confirmDelete() {
		deleting = false;
		if (await request('', { method: 'DELETE' }, `Failed to delete ${noun}`)) {
			toast.success(coding ? 'Task deleted' : 'Conversation deleted');
			await goto(resolve('/'));
			await invalidateAll();
		}
	}
</script>

<DropdownMenu.DropdownMenu bind:open>
	<!-- The heading wraps the button, so the title stays a heading for screen readers. -->
	<h1 class="flex min-w-0">
		<DropdownMenu.Trigger>
			{#snippet child({ props })}
				<button
					{...props}
					type="button"
					class="-ml-2.5 flex min-w-0 cursor-pointer flex-col justify-center rounded-xl px-2.5 text-left transition-colors outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-expanded:bg-accent max-sm:min-h-10 max-sm:py-0.5 sm:h-8 sm:pointer-coarse:h-10"
					{title}
				>
					<span class="flex max-w-full min-w-0 items-center gap-1.5">
						<span
							class="truncate text-[15px] leading-5 font-semibold sm:font-medium md:text-base md:leading-5"
							>{title}</span
						>
						<ChevronDownIcon
							class="size-3.5 shrink-0 transition-transform motion-reduce:transition-none {open
								? 'rotate-180'
								: ''}"
							aria-hidden="true"
						/>
					</span>
					{#if subtitle}
						<span
							class="flex max-w-full min-w-0 items-center gap-2 text-xs leading-4 font-normal text-muted-foreground sm:hidden"
						>
							{@render subtitle()}
						</span>
					{/if}
					<span class="sr-only"
						>, {coding ? 'task details and actions' : 'conversation actions'}</span
					>
				</button>
			{/snippet}
		</DropdownMenu.Trigger>
	</h1>
	<DropdownMenu.Content
		align="start"
		collisionPadding={8}
		{onCloseAutoFocus}
		class="max-h-(--bits-dropdown-menu-content-available-height) w-80 max-w-[calc(100vw-1rem)]"
	>
		{#if taskError}
			<div class="mb-1 flex gap-2.5 rounded-2xl bg-destructive/10 px-3 py-2 text-xs leading-4">
				<CircleAlertIcon class="size-4 shrink-0 text-destructive" aria-hidden="true" />
				<div class="min-w-0">
					<p class="font-medium text-destructive">The last run failed</p>
					<p class="line-clamp-4 break-words text-muted-foreground" title={taskError}>
						{taskError}
					</p>
				</div>
			</div>
		{/if}

		<!--
			What you do with the chat. The phone-only rows are header buttons on wider screens;
			they aren't rendered there, where hidden items would still take arrow-key focus.
		-->
		{#if isPhone.current}
			{#if coding?.prUrl}
				<DropdownMenu.Item>
					{#snippet child({ props })}
						<!-- eslint-disable svelte/no-navigation-without-resolve -- external pull request URL -->
						<a {...props} href={coding.prUrl} target="_blank" rel="noopener noreferrer">
							<PullRequestIcon state={coding.prState} class="size-4" />
							{prNumber ? `Open PR ${prNumber}` : 'Open pull request'}
							{#if coding.prState}
								<span class="ml-auto font-normal text-muted-foreground">
									{CODING_PR_STATE_STYLE[coding.prState].label}
								</span>
							{/if}
						</a>
						<!-- eslint-enable svelte/no-navigation-without-resolve -->
					{/snippet}
				</DropdownMenu.Item>
			{:else if oncreatepr}
				<DropdownMenu.Item onSelect={oncreatepr}>
					<GitPullRequestCreateIcon class="size-4" />
					Create pull request
				</DropdownMenu.Item>
			{/if}
			{#if onchanges}
				<DropdownMenu.Item onSelect={onchanges}>
					<FileDiffIcon class="size-4" />
					Changes
					<DiffStat diff={coding?.diff ?? null} class="ml-auto" />
				</DropdownMenu.Item>
			{/if}
			{#if onmodel}
				<DropdownMenu.Item onSelect={() => (pickModelOnClose = true)}>
					<BoxIcon class="size-4" />
					<span class="shrink-0">Change model…</span>
					{#if modelName}
						<span class="ml-auto truncate pl-2 font-normal text-muted-foreground">{modelName}</span>
					{/if}
				</DropdownMenu.Item>
			{/if}
		{/if}
		{#if coding}
			<CodingSettingsMenuItem {coding} onselect={onsettings} />
		{/if}
		{#if onpreview}
			<DropdownMenu.Item onSelect={onpreview}>
				<AppWindowIcon class="size-4" />
				Browser preview
			</DropdownMenu.Item>
		{/if}
		{#if oncanvas}
			<DropdownMenu.Item onSelect={oncanvas}>
				<LayoutDashboardIcon class="size-4" />
				Open canvas
			</DropdownMenu.Item>
		{/if}
		{#if onhandoff}
			<DropdownMenu.Item onSelect={onhandoff}>
				<SquareTerminalIcon class="size-4" />
				Hand off to coding agent…
			</DropdownMenu.Item>
		{/if}
		{#if conversation.agentId}
			<!-- The chat runs as (or was started by) an agent: jump to its setup. -->
			<DropdownMenu.Item onSelect={() => goto(resolve(`/agents/${conversation.agentId}`))}>
				<BotIcon class="size-4" />
				Open agent
			</DropdownMenu.Item>
		{/if}
		{#if coding?.branch}
			<CopyBranchMenuItem branch={coding.branch} />
		{/if}
		{#if hasChatActions}
			<DropdownMenu.Separator />
		{/if}

		{#if contextUsage}
			<!-- Read-only: how much of the model's context the chat fills, as of the last reply. -->
			<div
				class="px-3 pt-1.5 pb-2 text-xs text-muted-foreground"
				title="As of the latest reply from {contextUsage.modelId
					.split('/')
					.pop()}{contextUsage.length
					? ''
					: '. Its context window size is unknown, so no percentage is shown.'}"
			>
				<div class="flex items-baseline justify-between gap-2">
					<span class="font-medium">Context</span>
					<span class="text-foreground tabular-nums">
						{#if contextUsage.length}
							{formatCount(contextUsage.tokens)}<span class="text-muted-foreground"
								>&nbsp;/&nbsp;{formatCount(contextUsage.length)}</span
							>
						{:else}
							{formatCount(contextUsage.tokens)}&nbsp;<span class="text-muted-foreground"
								>tokens used</span
							>
						{/if}
					</span>
				</div>
				{#if contextPercent !== null}
					<div
						class="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted-foreground/15"
						role="meter"
						aria-label="Context used"
						aria-valuemin={0}
						aria-valuemax={100}
						aria-valuenow={contextPercent}
						aria-valuetext="{contextPercent}% of the context window{contextNote
							? `, ${contextNote.toLowerCase()}`
							: ''}"
					>
						<div class="h-full rounded-full {contextTone}" style:width="{contextPercent}%"></div>
					</div>
					<p class="mt-1 flex justify-between gap-2 tabular-nums">
						<span class="text-foreground/70">{contextPercent}% used</span>
						{#if contextNote}
							<span class="font-medium {contextNoteTone}">{contextNote}</span>
						{/if}
					</p>
					{#if contextPercent >= 90}
						<!-- What happens next, so a full bar doesn't read as a dead end. -->
						<p class="mt-1 leading-4">Older messages will be summarised to make room.</p>
					{/if}
				{/if}
			</div>
			<DropdownMenu.Separator />
		{/if}
		{#if coding}
			<CodingTaskDetails {coding} {environmentName} />
			<DropdownMenu.Separator />
		{/if}

		<DropdownMenu.Item onSelect={openRename}>
			<PencilIcon class="size-4" />
			Rename…
		</DropdownMenu.Item>
		{#if !settled}
			<DropdownMenu.Item onSelect={togglePin}>
				{#if conversation.pinned}
					<PinOffIcon class="size-4" /> Unpin
				{:else}
					<PinIcon class="size-4" /> Pin
				{/if}
			</DropdownMenu.Item>
		{/if}
		<SnoozeMenuItems
			{conversation}
			onchanged={snoozeChanged}
			oncustom={() => (pickingSnooze = true)}
		/>
		<DropdownMenu.Item onSelect={toggleRead}>
			{#if unread}
				<MailOpenIcon class="size-4" /> Mark as read
			{:else}
				<MailIcon class="size-4" /> Mark as unread
			{/if}
		</DropdownMenu.Item>
		<DropdownMenu.Item onSelect={exportConversation}>
			<DownloadIcon class="size-4" />
			Export
		</DropdownMenu.Item>
		{#if showPrivacy}
			{#if conversation.private}
				<DropdownMenu.Item
					disabled={savingPrivacy}
					class="items-start"
					onSelect={() => (confirmingPublic = true)}
				>
					<LockOpenIcon class="mt-0.5 size-4" />
					<span class="flex min-w-0 flex-col">
						<span>Make public…</span>
						<span class="text-xs font-normal text-muted-foreground">
							Private: only models trusted with private data can continue this chat.
						</span>
					</span>
				</DropdownMenu.Item>
			{:else if privateData.available}
				<DropdownMenu.Item disabled={savingPrivacy} onSelect={() => (confirmingPrivate = true)}>
					<LockIcon class="size-4" />
					Make private…
				</DropdownMenu.Item>
			{:else}
				<!-- No trusted provider yet: say why, and (for admins) where to set one up. -->
				<DropdownMenu.Item
					disabled={!isAdmin}
					class="items-start"
					title="Private chats need a provider trusted with private data"
					onSelect={() => goto(resolve('/settings/providers'))}
				>
					<LockIcon class="mt-0.5 size-4" />
					<span class="flex min-w-0 flex-col">
						<span>Make private</span>
						<span class="text-xs font-normal text-muted-foreground">
							{isAdmin
								? 'Trust a provider in Settings → Providers first'
								: 'Needs a provider trusted with private data'}
						</span>
					</span>
				</DropdownMenu.Item>
			{/if}
		{/if}
		<DropdownMenu.Item onSelect={toggleSettled}>
			{#if settled}
				<ArchiveRestoreIcon class="size-4" /> Un-settle
			{:else}
				<ArchiveIcon class="size-4" /> Settle
			{/if}
		</DropdownMenu.Item>
		<DropdownMenu.Separator />
		<DropdownMenu.Item variant="destructive" onSelect={() => (deleting = true)}>
			<Trash2Icon class="size-4" />
			Delete…
		</DropdownMenu.Item>
	</DropdownMenu.Content>
</DropdownMenu.DropdownMenu>

<Dialog.Root open={renaming} onOpenChange={(open) => (renaming = open)}>
	<Dialog.Content>
		<Dialog.Header>
			<Dialog.Title>Rename {noun}</Dialog.Title>
		</Dialog.Header>
		<form onsubmit={submitRename} class="flex flex-col gap-4">
			<Input bind:value={renameText} maxlength={200} placeholder="Title" />
			<Dialog.Footer>
				<Button type="submit">Save</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>

<Lazy when={pickingSnooze} load={() => import('./SnoozeDialog.svelte')}>
	{#snippet children(SnoozeDialog)}
		<SnoozeDialog
			conversation={pickingSnooze ? conversation : null}
			onclose={() => (pickingSnooze = false)}
			onchanged={snoozeChanged}
		/>
	{/snippet}
</Lazy>

<Dialog.Root open={confirmingPublic} onOpenChange={(open) => (confirmingPublic = open)}>
	<Dialog.Content>
		<Dialog.Header>
			<Dialog.Title>Make this chat public?</Dialog.Title>
			<Dialog.Description>
				Making it public lets models that aren't trusted with private data see this chat's history,
				including any private data it read.
				{#if conversation.privateReason}
					Chatty won't mark this chat private again automatically.
				{/if}
			</Dialog.Description>
		</Dialog.Header>
		<Dialog.Footer>
			<Button variant="outline" onclick={() => (confirmingPublic = false)}>Keep private</Button>
			<Button
				variant="outline"
				class="border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive"
				onclick={makePublic}>Make public</Button
			>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>

<Lazy when={confirmingPrivate} load={() => import('./MakePrivateDialog.svelte')}>
	{#snippet children(MakePrivateDialog)}
		<MakePrivateDialog
			targets={confirmingPrivate ? [conversation] : null}
			admin={isAdmin}
			onclose={() => (confirmingPrivate = false)}
			ondone={({ conversation: updated }) => madePrivate(updated)}
		/>
	{/snippet}
</Lazy>

<Dialog.Root open={deleting} onOpenChange={(open) => (deleting = open)}>
	<Dialog.Content>
		<Dialog.Header>
			<Dialog.Title>Delete {noun}?</Dialog.Title>
			<Dialog.Description>
				"{conversation.title || (coding ? 'New task' : 'New chat')}" will be moved to trash and
				purged after 30 days.
			</Dialog.Description>
		</Dialog.Header>
		<Dialog.Footer>
			<Button variant="outline" onclick={() => (deleting = false)}>Cancel</Button>
			<Button variant="destructive" onclick={confirmDelete}>Delete</Button>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
