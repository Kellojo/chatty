<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { goto, invalidateAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { MediaQuery, SvelteMap, SvelteSet } from 'svelte/reactivity';
	import { flip } from 'svelte/animate';
	import { cubicOut } from 'svelte/easing';
	import { fade } from 'svelte/transition';
	import { toast } from 'svelte-sonner';
	import ArchiveIcon from '@lucide/svelte/icons/archive';
	import ArchiveRestoreIcon from '@lucide/svelte/icons/archive-restore';
	import BotIcon from '@lucide/svelte/icons/bot';
	import BrainIcon from '@lucide/svelte/icons/brain';
	import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
	import InboxIcon from '@lucide/svelte/icons/inbox';
	import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
	import CircleDotDashedIcon from '@lucide/svelte/icons/circle-dot-dashed';
	import CodeIcon from '@lucide/svelte/icons/code';
	import EllipsisIcon from '@lucide/svelte/icons/ellipsis';
	import FolderIcon from '@lucide/svelte/icons/folder';
	import FolderOpenIcon from '@lucide/svelte/icons/folder-open';
	import GaugeIcon from '@lucide/svelte/icons/gauge';
	import LoaderCircleIcon from '@lucide/svelte/icons/loader-circle';
	import MailIcon from '@lucide/svelte/icons/mail';
	import MailOpenIcon from '@lucide/svelte/icons/mail-open';
	import MessageCircleIcon from '@lucide/svelte/icons/message-circle';
	import PencilIcon from '@lucide/svelte/icons/pencil';
	import PinIcon from '@lucide/svelte/icons/pin';
	import LockIcon from '@lucide/svelte/icons/lock';
	import ListChecksIcon from '@lucide/svelte/icons/list-checks';
	import PinOffIcon from '@lucide/svelte/icons/pin-off';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import SquarePenIcon from '@lucide/svelte/icons/square-pen';
	import { isChatContext } from './sidebar-state.svelte.js';
	import SettingsIcon from '@lucide/svelte/icons/settings';
	import KeyboardIcon from '@lucide/svelte/icons/keyboard';
	import LayoutDashboardIcon from '@lucide/svelte/icons/layout-dashboard';
	import SparklesIcon from '@lucide/svelte/icons/sparkles';
	import Trash2Icon from '@lucide/svelte/icons/trash-2';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import XIcon from '@lucide/svelte/icons/x';
	import PanelLeftIcon from '@lucide/svelte/icons/panel-left';
	import { Button } from '$lib/components/ui/button/index.js';
	import * as DropdownMenu from '$lib/components/ui/dropdown-menu/index.js';
	import { Input } from '$lib/components/ui/input/index.js';
	import * as Dialog from '$lib/components/ui/dialog/index.js';
	import { syncAnimation } from '$lib/sync-animation.js';
	import {
		highlightTerms,
		queryTerms,
		type HighlightSegment,
		type SearchMatch
	} from '$lib/search-highlight.js';
	import UserAvatar from './UserAvatar.svelte';
	import { activeChats } from '$lib/state/active-chats.svelte.js';
	import { serverActiveChats } from '$lib/state/chat-status.svelte.js';
	import { onServerEvent, onServerEventResync } from '$lib/state/events.svelte.js';
	import { invalidateWhenIdle, scheduleInvalidate } from '$lib/state/invalidate-when-idle.js';
	import { CONVERSATIONS_KEY } from '$lib/load-keys.js';
	import { shortcutLabel } from '$lib/state/shortcuts.js';
	import { formatAge, formatListTime } from '$lib/formats.js';
	import { version } from '$lib/version.js';
	import { groupByProject, titleInProject } from '$lib/project-groups.js';
	import type { Conversation } from '$lib/types.js';
	import type { CodingTaskStatus } from '$lib/coding-environments.js';
	import { CODING_PR_STATE_STYLE, WAITING_HINT } from '$lib/coding-status.js';
	import CodingRunTimer from './CodingRunTimer.svelte';
	import WaitingMark from './WaitingMark.svelte';
	import PullRequestIcon from './PullRequestIcon.svelte';
	import { PlanLimits } from './usage/plan-limits.svelte.js';
	import RailLimits from './usage/RailLimits.svelte';
	import SidebarPlanLimits from './usage/SidebarPlanLimits.svelte';
	import AnimatedNumber from './AnimatedNumber.svelte';
	import SnoozeMenuItems from './SnoozeMenuItems.svelte';
	import { markedUnread, setConversationRead } from './marked-unread.svelte.js';
	import Lazy from './Lazy.svelte';
	import AlarmClockIcon from '@lucide/svelte/icons/alarm-clock';
	import { formatSnoozeTime, isSnoozed } from '$lib/snooze.js';

	let {
		user,
		conversations,
		hasMore,
		unreadIds,
		failedUnreadIds = [],
		snoozed = [],
		settledCount,
		autoSettleDays,
		panel = true,
		oninbox,
		onclose,
		onshowshortcuts,
		onopenresult,
		closeButton = $bindable(null),
		searchInput = $bindable(null)
	}: {
		user: { name: string; email: string; image: string | null; role: string };
		conversations: Conversation[];
		hasMore: boolean;
		unreadIds: string[];
		/** Unread chats whose newest reply failed: shown as "Failed", not "New reply". */
		failedUnreadIds?: string[];
		/** Snoozed chats, soonest to wake first; listed under the Later filter. */
		snoozed?: Conversation[];
		settledCount: number;
		autoSettleDays: number;
		/** Desktop: whether the Inbox panel shows beside the rail (only on chat pages). */
		panel?: boolean;
		/** Desktop: the rail's Inbox while the panel is hidden; shows it (and a chat). */
		oninbox?: () => void;
		onclose: () => void;
		/** Opens the keyboard shortcuts dialog. */
		onshowshortcuts: () => void;
		/** A search result was opened from the keyboard; focus belongs in the chat now. */
		onopenresult?: () => void;
		/** The header's close button, so the layout can move focus to it on open. */
		closeButton?: HTMLElement | null;
		/** The search box, so the layout's search shortcut can focus it after opening the sidebar. */
		searchInput?: HTMLInputElement | null;
	} = $props();

	const isMobile = new MediaQuery('(max-width: 767px)');
	// Private chats get a lock, only while the private-data feature is on.
	const showPrivate = $derived(
		(page.data?.privateData as { enabled?: boolean } | undefined)?.enabled === true
	);
	// Chats can be made private once a provider is trusted with private data.
	const canMakePrivate = $derived(
		showPrivate &&
			(page.data?.privateData as { available?: boolean } | undefined)?.available === true
	);

	// ── multi-select (bulk mark read, settle, make private, delete) ─────────
	/** Picking chats: rows show checkboxes, and a click picks rather than opens. */
	let selecting = $state(false);
	const selected = new SvelteMap<string, Conversation>();
	/** The chats the Make private dialog is open for. */
	let makePrivateTargets = $state<Pick<Conversation, 'id' | 'title'>[] | null>(null);
	let bulkBusy = $state(false);
	let bulkDeleting = $state(false);

	/** Why a chat can't be made private, or null when it can. */
	function notPrivatableReason(c: Conversation): string | null {
		if (c.coding) return 'Coding tasks run on a T3 machine and cannot be private';
		if (c.private) return 'Already private';
		return null;
	}

	/** The picked chats that can still be made private. */
	const privatable = $derived(
		[...selected.values()].filter((c) => notPrivatableReason(c) === null)
	);
	/** The picked chats that aren't settled yet. */
	const unsettled = $derived([...selected.values()].filter((c) => c.settledAt === null));

	function startSelecting(c?: Conversation) {
		selected.clear();
		selecting = true;
		if (c) selected.set(c.id, c);
	}

	function stopSelecting() {
		selecting = false;
		selected.clear();
	}

	/**
	 * Leaves selection on request (Esc, ✕). The toolbar that had focus goes away,
	 * so focus moves to the first picked row, or else the search box.
	 */
	function cancelSelecting() {
		const first = [...selected.keys()][0];
		const link = first
			? listEl?.querySelector<HTMLElement>(`a[data-conversation-id="${CSS.escape(first)}"]`)
			: null;
		stopSelecting();
		(link ?? searchInput)?.focus();
	}

	function toggleSelectAll() {
		if (allShownSelected) selected.clear();
		else for (const c of shownRows) selected.set(c.id, c);
	}

	/** A row's background: the picked rows while selecting, else the open chat. */
	function rowHighlight(id: string): string {
		// A tint plus an edge mark, so picked rows don't read as hovered or unread ones.
		if (selecting && selected.has(id)) {
			return 'bg-primary/10 text-foreground shadow-[inset_2px_0_0_var(--primary)] dark:bg-primary/20';
		}
		// The open chat: a firmer tint, visible in both themes.
		return !selecting && id === currentId
			? 'bg-accent text-accent-foreground dark:bg-foreground/10'
			: 'hover:bg-accent/50';
	}

	function toggleSelected(c: Conversation) {
		if (selected.has(c.id)) selected.delete(c.id);
		else selected.set(c.id, c);
	}

	/** A row's link: opens the chat, or picks it while selecting. */
	function onRowClick(event: MouseEvent, c: Conversation) {
		if (!selecting) {
			handleNavigate();
			return;
		}
		event.preventDefault();
		toggleSelected(c);
	}

	async function madePrivate() {
		makePrivateTargets = null;
		stopSelecting();
		await invalidateAll();
		await refreshSettled();
	}

	/** Runs one request per chat; returns the ones that succeeded. */
	async function forEachChat(
		rows: Conversation[],
		run: (c: Conversation) => Promise<Response>
	): Promise<{ done: Conversation[]; failed: Conversation[] }> {
		bulkBusy = true;
		try {
			const results = await Promise.all(rows.map((c) => run(c).catch(() => null)));
			return {
				done: rows.filter((_, i) => results[i]?.ok),
				failed: rows.filter((_, i) => !results[i]?.ok)
			};
		} finally {
			bulkBusy = false;
		}
	}

	/**
	 * After a bulk action: leave selection when everything worked, else keep
	 * just the chats that failed picked, ready to retry.
	 */
	function settleSelection(failed: Conversation[]) {
		if (failed.length === 0) {
			stopSelecting();
			return;
		}
		selected.clear();
		for (const c of failed) selected.set(c.id, c);
	}

	const plural = (n: number) => `${n} ${n === 1 ? 'conversation' : 'conversations'}`;
	const failedNote = (failed: Conversation[], action: string) =>
		`Couldn't ${action} ${plural(failed.length)}; ${failed.length === 1 ? 'it stays' : 'they stay'} selected`;

	/** Settles the picked chats that aren't settled yet. */
	async function bulkSettle() {
		const { done, failed } = await forEachChat(unsettled, (c) =>
			fetch(`/api/conversations/${c.id}/settle`, { method: 'POST' })
		);
		settleSelection(failed);
		await invalidateAll();
		await refreshSettled();
		if (failed.length) toast.error(failedNote(failed, 'settle'));
		if (done.length) {
			toast.success(`${plural(done.length)} settled`, {
				action: { label: 'Undo', onClick: () => void undoBulkSettle(done) }
			});
		}
	}

	/** Un-settles chats a bulk settle put away, pinning the ones it unpinned again. */
	async function undoBulkSettle(rows: Conversation[]) {
		const unsettle = await forEachChat(rows, (c) =>
			fetch(`/api/conversations/${c.id}/settle`, { method: 'DELETE' })
		);
		const repin = await forEachChat(
			unsettle.done.filter((c) => c.pinned),
			(c) => fetch(`/api/conversations/${c.id}/pin`, { method: 'POST' })
		);
		await invalidateAll();
		await refreshSettled();
		if (unsettle.failed.length || repin.failed.length) {
			const parts = [
				unsettle.failed.length ? `un-settle ${plural(unsettle.failed.length)}` : null,
				repin.failed.length ? `re-pin ${plural(repin.failed.length)}` : null
			].filter(Boolean);
			toast.error(`Couldn't ${parts.join(' or ')}`);
		}
		if (unsettle.done.length) toast.success(`${plural(unsettle.done.length)} restored`);
	}

	/** The picked chats showing as unread (a new reply, or a failure not yet seen). */
	const unreadSelected = $derived(
		[...selected.values()].filter((c) => {
			const state = rowState(c);
			return state === 'unread' || state === 'failed';
		})
	);

	async function bulkMarkRead() {
		const { done, failed } = await forEachChat(unreadSelected, (c) =>
			fetch(`/api/conversations/${c.id}/read`, { method: 'POST' })
		);
		settleSelection(failed);
		if (done.some((c) => c.id === markedUnread.id)) markedUnread.id = null;
		await invalidateAll();
		if (failed.length) toast.error(failedNote(failed, 'mark as read'));
	}

	async function bulkDelete() {
		bulkDeleting = false;
		const { done, failed } = await forEachChat([...selected.values()], (c) =>
			fetch(`/api/conversations/${c.id}`, { method: 'DELETE' })
		);
		settleSelection(failed);
		for (const c of done) forgetConversation(c.id);
		if (done.length) toast.success(`${plural(done.length)} deleted`);
		if (failed.length) toast.error(failedNote(failed, 'delete'));
		if (done.some((c) => c.id === currentId)) await goto(resolve('/'));
		await invalidateAll();
	}

	function handleNavigate() {
		if (isMobile.current) onclose();
	}

	/**
	 * Rows paged in below the layout's first page, and the first page (`base`)
	 * they continue. A sidebar refresh brings a new base; the paged rows then
	 * stay (minus any the new base now holds) while the same range is fetched
	 * again, so scrolling down isn't undone by every refresh.
	 */
	let paged = $state.raw<{ base: Conversation[]; rows: Conversation[]; hasMore: boolean }>(
		(() => ({ base: conversations, rows: [], hasMore }))()
	);
	let loadingMore = $state(false);

	const extras = $derived.by(() => {
		if (paged.base === conversations) return paged.rows;
		const inBase = new Set(conversations.map((c) => c.id));
		return paged.rows.filter((c) => !inBase.has(c.id));
	});
	const hasMorePages = $derived(paged.rows.length > 0 ? paged.hasMore : hasMore);

	function observeSentinel(node: HTMLElement) {
		const observer = new IntersectionObserver((entries) => {
			if (entries.some((e) => e.isIntersecting)) void loadMore();
		});
		observer.observe(node);
		return () => observer.disconnect();
	}

	/** One page of the active list; `limit` is capped at 200 by the endpoint. */
	async function fetchConversations(
		offset: number,
		limit?: number
	): Promise<{ conversations: Conversation[]; hasMore: boolean } | null> {
		const res = await fetch(
			`/api/conversations?offset=${offset}${limit ? `&limit=${limit}` : ''}`
		).catch(() => null);
		if (!res?.ok) return null;
		return (await res.json()) as { conversations: Conversation[]; hasMore: boolean };
	}

	function appendNew(known: Conversation[], rows: Conversation[]): Conversation[] {
		const ids = new Set(known.map((c) => c.id));
		// Pages fetched while the list shifts can overlap, also with each other.
		return rows.filter((c, i) => !ids.has(c.id) && rows.findIndex((r) => r.id === c.id) === i);
	}

	async function loadMore() {
		if (loadingMore || !hasMorePages) return;
		loadingMore = true;
		try {
			const base = conversations;
			const rows = extras;
			const data = await fetchConversations(base.length + rows.length);
			if (!data) return;
			// Kept against the base it continues; if that was replaced meanwhile,
			// the effect below fetches the whole range again.
			paged = {
				base,
				rows: [...rows, ...appendNew([...base, ...rows], data.conversations)],
				hasMore: data.hasMore
			};
		} finally {
			loadingMore = false;
		}
	}

	/** Fetches the paged-in range again after the first page was refreshed. */
	async function refreshPaged(base: Conversation[], count: number) {
		loadingMore = true;
		try {
			const rows: Conversation[] = [];
			let more = true;
			while (more && rows.length < count) {
				const data = await fetchConversations(
					base.length + rows.length,
					Math.min(200, count - rows.length)
				);
				if (!data) {
					// Keep what's showing rather than retrying in a loop.
					paged = { base, rows: extras, hasMore: paged.hasMore };
					return;
				}
				rows.push(...data.conversations);
				more = data.hasMore && data.conversations.length > 0;
			}
			paged = { base, rows: appendNew(base, rows), hasMore: more };
		} finally {
			loadingMore = false;
		}
	}

	$effect(() => {
		if (loadingMore || paged.base === conversations || paged.rows.length === 0) return;
		const base = conversations;
		const count = paged.rows.length;
		untrack(() => void refreshPaged(base, count));
	});

	const allConversations = $derived([...conversations, ...extras]);

	const SETTLED_OPEN_KEY = 'chatty.sidebar.settledOpen';
	let settledOpen = $state(false);
	let settledItems = $state<Conversation[] | null>(null);
	let settledHasMore = $state(false);
	let settledLoading = $state(false);
	let settledError = $state(false);

	/** Spoken status for the shelf; background refreshes of a shown list stay silent. */
	const settledAnnouncement = $derived.by(() => {
		if (!settledOpen) return '';
		const empty = !settledItems?.length;
		if (settledError) {
			return empty ? "Couldn't load the settled list" : "Couldn't load more of the settled list";
		}
		return empty && settledLoading ? 'Loading settled conversations' : '';
	});

	async function loadSettled(reset: boolean) {
		if (settledLoading && !reset) return;
		settledLoading = true;
		settledError = false;
		try {
			const offset = reset ? 0 : (settledItems?.length ?? 0);
			// A refresh keeps as many rows as are showing, so "Show more" isn't undone.
			const limit = reset && settledItems?.length ? `&limit=${settledItems.length}` : '';
			const res = await fetch(`/api/conversations/settled?offset=${offset}${limit}`).catch(
				() => null
			);
			if (!res?.ok) {
				settledError = true;
				return;
			}
			const data = (await res.json()) as { conversations: Conversation[]; hasMore: boolean };
			const previous = reset ? [] : (settledItems ?? []);
			const known = new Set(previous.map((c) => c.id));
			settledItems = [...previous, ...data.conversations.filter((c) => !known.has(c.id))];
			settledHasMore = data.hasMore;
		} finally {
			settledLoading = false;
		}
	}

	// The whole list's Working group folds away (remembered); its header keeps the count.
	const WORKING_OPEN_KEY = 'chatty.sidebar.workingOpen';
	let workingOpen = $state(true);
	function toggleWorking() {
		workingOpen = !workingOpen;
		try {
			localStorage.setItem(WORKING_OPEN_KEY, workingOpen ? '1' : '0');
		} catch {
			// storage unavailable; the group just won't remember its state
		}
	}

	// Projects with several tasks fold away too, each on its own (remembered).
	const FOLDED_PROJECTS_KEY = 'chatty.sidebar.foldedProjects';
	const foldedProjects = new SvelteSet<string>();
	function toggleProject(project: string) {
		if (!foldedProjects.delete(project)) foldedProjects.add(project);
		try {
			localStorage.setItem(FOLDED_PROJECTS_KEY, JSON.stringify([...foldedProjects]));
		} catch {
			// storage unavailable; the project just won't remember its state
		}
	}
	function restoreFoldedProjects() {
		try {
			const saved: unknown = JSON.parse(localStorage.getItem(FOLDED_PROJECTS_KEY) ?? '[]');
			if (!Array.isArray(saved)) return;
			for (const p of saved) if (typeof p === 'string') foldedProjects.add(p);
		} catch {
			// storage unavailable or unreadable; every project starts open
		}
	}

	function toggleSettledShelf() {
		settledOpen = !settledOpen;
		try {
			localStorage.setItem(SETTLED_OPEN_KEY, settledOpen ? '1' : '0');
		} catch {
			// storage unavailable; the shelf just won't remember its state
		}
		if (settledOpen) void loadSettled(true);
	}

	/**
	 * Drops a deleted conversation from the lists the sidebar holds itself (paged-in
	 * rows, the settled shelf, search results); the layout data is reloaded separately.
	 */
	function forgetConversation(id: string) {
		selected.delete(id);
		if (paged.rows.some((c) => c.id === id)) {
			paged = { ...paged, rows: paged.rows.filter((c) => c.id !== id) };
		}
		if (settledItems?.some((c) => c.id === id)) {
			settledItems = settledItems.filter((c) => c.id !== id);
		}
		if (searchResults?.some((c) => c.id === id)) {
			searchResults = searchResults.filter((c) => c.id !== id);
			if (activeResultId === id) activeResultId = null;
		}
	}

	/** Refreshes everything that depends on settled state after a change. */
	async function refreshSettled() {
		if (settledOpen) void loadSettled(true);
		else settledItems = null;
		if (searchResults) void search();
	}

	let query = $state('');
	let searchResults = $state<Conversation[] | null>(null);
	/** Why each result matched in its messages, and the words to mark in titles. */
	let searchMatchesById = $state<Record<string, SearchMatch>>({});
	let searchTerms = $state<string[]>([]);
	let activeResultId = $state<string | null>(null);
	let renameTarget = $state<Conversation | null>(null);
	let renameText = $state('');
	let deleteTarget = $state<Conversation | null>(null);
	/** The chat the custom snooze time dialog is open for. */
	let snoozeTarget = $state<Conversation | null>(null);
	/** `attention`: agents whose newest run failed or waits on an answer. */
	let agentStats = $state<{ running: number; total: number; attention: number } | null>(null);
	let memoryCount = $state<number | null>(null);
	let skillCount = $state<number | null>(null);
	let requestStats = $state<{ running: number; total: number } | null>(null);
	const planLimits = new PlanLimits(() => user.role === 'admin');
	/** A low limit the rail has no room to show, which the Usage item flags instead. */
	let usageAlert = $state<'warning' | 'critical' | null>(null);

	function refreshAgentStats() {
		fetch('/api/agents/stats')
			.then((r) => (r.ok ? r.json() : null))
			.then((d) => {
				if (d) agentStats = d;
			})
			.catch(() => {});
	}

	function refreshMemoryCount() {
		fetch('/api/memory/stats')
			.then((r) => (r.ok ? r.json() : null))
			.then((d) => {
				if (d) memoryCount = d.count;
			})
			.catch(() => {});
	}

	function refreshSkillCount() {
		fetch('/api/skills/stats')
			.then((r) => (r.ok ? r.json() : null))
			.then((d) => {
				if (d) skillCount = d.count;
			})
			.catch(() => {});
	}

	function refreshRequestCount() {
		fetch('/api/proxy-requests/stats')
			.then((r) => (r.ok ? r.json() : null))
			.then((d) => {
				if (d) requestStats = { running: d.running ?? 0, total: d.count };
			})
			.catch(() => {});
	}

	async function refreshActiveChats() {
		const res = await fetch('/api/chat/active');
		if (!res.ok) return;
		const { streams } = (await res.json()) as {
			streams: Array<{ conversationId: string; startedAt: number }>;
		};
		const next = new Map(streams.map((s) => [s.conversationId, s.startedAt]));
		let completed = false;
		for (const id of serverActiveChats.keys()) {
			if (!next.has(id)) completed = true;
		}
		serverActiveChats.clear();
		for (const [id, startedAt] of next) serverActiveChats.set(id, startedAt);
		if (completed) await invalidateWhenIdle(CONVERSATIONS_KEY);
	}

	onMount(() => planLimits.start());

	onMount(() => {
		try {
			settledOpen = localStorage.getItem(SETTLED_OPEN_KEY) === '1';
		} catch {
			settledOpen = false;
		}
		if (settledOpen) void loadSettled(true);
		try {
			workingOpen = localStorage.getItem(WORKING_OPEN_KEY) !== '0';
		} catch {
			workingOpen = true;
		}
		restoreFoldedProjects();
		refreshAgentStats();
		refreshMemoryCount();
		refreshSkillCount();
		if (user.role === 'admin') refreshRequestCount();
		refreshActiveChats().catch(() => {});
		// Stream and new-chat events only change the sidebar's list, so they
		// refresh just that; conversation changes may also show on the open page.
		// An open chat reloads only for its own changes: its page load is the
		// heaviest one (a page of messages), and a running coding task elsewhere
		// changes often. Other pages may show any conversation, so they reload.
		const affectsOpenPage = (conversationIds: string[]) =>
			page.route.id !== '/(app)/chat/[id]' || conversationIds.includes(page.params.id ?? '');
		const isOpenChat = (conversationId: string) =>
			page.route.id === '/(app)/chat/[id]' && page.params.id === conversationId;
		// Batched with the open chat's own read-marker refresh (see scheduleInvalidate).
		const refresh = (reloadPage = true) =>
			void scheduleInvalidate(reloadPage ? undefined : CONVERSATIONS_KEY);
		const offEvents = onServerEvent((event) => {
			switch (event.type) {
				case 'chat.stream.started':
					serverActiveChats.set(event.conversationId, event.startedAt ?? Date.now());
					break;
				case 'chat.stream.finished':
					serverActiveChats.delete(event.conversationId);
					refresh(false);
					break;
				case 'chat.created':
					refresh(false);
					break;
				case 'conversation.updated':
				case 'conversation.privacy':
				case 'coding.task.updated':
					refresh(affectsOpenPage([event.conversationId]));
					break;
				case 'conversation.settle_changed':
					refresh(affectsOpenPage(event.conversationIds));
					void refreshSettled();
					break;
				case 'conversation.snooze_changed':
					refresh(affectsOpenPage(event.conversationIds));
					if (searchResults) void search();
					break;
				case 'conversation.deleted':
					forgetConversation(event.conversationId);
					refresh(false);
					break;
				case 'agent.run.started':
				case 'agent.run.finished':
					refreshAgentStats();
					// Dispatched runs are chats: their row's state changes with the run,
					// and so does the open one's header.
					if (event.conversationId) refresh(isOpenChat(event.conversationId));
					break;
				case 'agent.run.awaiting_input':
					refreshAgentStats();
					refresh(false);
					break;
				case 'proxy.request.started':
				case 'proxy.request.finished':
					if (user.role === 'admin') refreshRequestCount();
					break;
				case 'memory.changed':
					refreshMemoryCount();
					break;
				case 'skills.changed':
					refreshSkillCount();
					break;
			}
		});
		const offResync = onServerEventResync(() => {
			refreshAgentStats();
			refreshMemoryCount();
			refreshSkillCount();
			if (user.role === 'admin') refreshRequestCount();
			refreshActiveChats().catch(() => {});
		});
		return () => {
			offEvents();
			offResync();
		};
	});

	const currentId = $derived(page.params.id ?? '');

	/** A snooze ending counts as activity: the chat comes back at the top. */
	const activityAt = (c: Conversation) => Math.max(c.updatedAt, c.wokeAt ?? 0);

	/** A row that waits on you: a question or approval, or a failure you haven't seen. */
	const needsYou = (state: RowState) => state === 'needs-you' || state === 'failed';
	/** A row with something you haven't seen: a reply, a finished task or a failure. */
	const isUnread = (state: RowState) => state === 'unread' || state === 'failed';

	/**
	 * The chips above the list; each but All narrows it to one kind of row. What needs
	 * you already leads the list (and the rail's Inbox counts it), so it has no chip.
	 */
	type Filter = 'all' | 'unread' | 'later';
	const FILTERS: { id: Filter; label: string }[] = [
		{ id: 'all', label: 'All' },
		{ id: 'unread', label: 'Unread' },
		{ id: 'later', label: 'Later' }
	];
	let filter = $state<Filter>('all');

	/**
	 * `collapsible`: the Working group at the end of the whole list (see toggleWorking).
	 * `byProject`: tasks of the same project are listed together under its name.
	 */
	type Group = {
		label: string;
		items: Conversation[];
		collapsible?: boolean;
		byProject?: boolean;
	};

	/**
	 * The inbox: what waits on you, then what's still running, then pinned
	 * chats, then everything else, newest activity first.
	 */
	const isWorking = (state: RowState) => state === 'working' || state === 'waiting';
	/** The states a project's header sums up; what needs you is never in a project's group. */
	const PROJECT_STATES: { state: RowState; word: string }[] = [
		{ state: 'unread', word: 'done' },
		{ state: 'working', word: 'working' },
		{ state: 'waiting', word: 'waiting' }
	];
	const byActivity = (a: Conversation, b: Conversation) => activityAt(b) - activityAt(a);

	/**
	 * `workingLast`: the whole list puts chats that are working at its end (above the
	 * Settled shelf), out of the way of the ones to read or answer; they rejoin their
	 * group once they finish. Narrowed lists keep them second, where they're found.
	 * A project with several tasks stays in one piece, though: all of it goes in Recent,
	 * so its tasks don't change places as they start and stop.
	 */
	function groupByState(items: Conversation[], workingLast = false): Group[] {
		const needs: Group = { label: 'Needs you', items: [] };
		const working: Group = { label: 'Working', items: [], collapsible: workingLast };
		const pinned: Group = { label: 'Pinned', items: [] };
		const recent: Group = { label: 'Recent', items: [], byProject: workingLast };
		for (const c of items) {
			const state = rowState(c);
			if (needsYou(state)) needs.items.push(c);
			else if (isWorking(state)) working.items.push(c);
			else if (c.pinned) pinned.items.push(c);
			else recent.items.push(c);
		}
		// The server lists pinned chats first; the state groups go by activity alone.
		needs.items.sort(byActivity);
		if (workingLast) {
			const inProject = new Set(
				groupByProject([...recent.items, ...working.items]).flatMap((g) =>
					g.project === null ? [] : g.items
				)
			);
			recent.items.push(...working.items.filter((c) => inProject.has(c)));
			recent.items.sort(byActivity);
			working.items = working.items.filter((c) => !inProject.has(c));
		}
		working.items.sort(byActivity);
		const groups = workingLast
			? [needs, pinned, recent, working]
			: [needs, working, pinned, recent];
		return groups.filter((g) => g.items.length > 0);
	}

	// A page loaded after the layout data may already hold a chat that woke since.
	const shownSnoozed = $derived.by(() => {
		const active = new Set(allConversations.map((c) => c.id));
		return snoozed.filter((c) => !active.has(c.id));
	});
	const needsYouCount = $derived(allConversations.filter((c) => needsYou(rowState(c))).length);
	const filterCounts = $derived.by(() => {
		const states = allConversations.map(rowState);
		return {
			all: 0,
			unread: states.filter(isUnread).length,
			later: shownSnoozed.length
		} satisfies Record<Filter, number>;
	});
	/** Snoozed chats are one run of rows, soonest to wake first. */
	const visibleGroups = $derived.by((): Group[] => {
		if (searchResults) return groupByState(searchResults);
		switch (filter) {
			case 'all':
				return groupByState(allConversations, true);
			case 'later':
				return [{ label: '', items: shownSnoozed }];
			case 'unread':
				// Grouped like the whole list, so a row keeps its place when you narrow it.
				return groupByState(allConversations.filter((c) => isUnread(rowState(c))));
		}
	});

	// Read live by the Working header: its list slot only changes with the keys.
	const workingCount = $derived(visibleGroups.find((g) => g.collapsible)?.items.length ?? 0);

	// Flattened into one keyed list (group headers + rows) so `animate:flip`
	// can animate rows moving between groups, not just within one.
	type ListEntry =
		| { kind: 'header'; key: string; label: string; collapsible?: boolean }
		| { kind: 'project'; key: string; project: string; items: Conversation[] }
		| { kind: 'row'; key: string; conversation: Conversation; project?: string; nested?: Nesting };
	/** A row listed under its project's header; the last one ends the guide line. */
	type Nesting = 'middle' | 'last';

	const toRow = (c: Conversation, project?: string, nested?: Nesting): ListEntry => ({
		kind: 'row',
		key: c.id,
		conversation: c,
		project,
		nested
	});
	/**
	 * Rows with tasks of the same project together under a header of their own, at the
	 * place of the newest one; the ones still working come last.
	 */
	function projectEntries(rows: Conversation[]): ListEntry[] {
		return groupByProject(rows).flatMap(({ project, items: tasks }): ListEntry[] => {
			if (project === null) return tasks.map((c) => toRow(c));
			const items = [
				...tasks.filter((c) => !isWorking(rowState(c))),
				...tasks.filter((c) => isWorking(rowState(c)))
			];
			return [
				{ kind: 'project', key: `project:${project}`, project, items },
				...(foldedProjects.has(project)
					? []
					: items.map((c, i) => toRow(c, project, i === items.length - 1 ? 'last' : 'middle')))
			];
		});
	}
	function groupEntries(g: Group): ListEntry[] {
		if (g.collapsible && !workingOpen) return [];
		return g.byProject ? projectEntries(g.items) : g.items.map((c) => toRow(c));
	}
	const visibleEntries = $derived(
		visibleGroups.flatMap((g): ListEntry[] => [
			...(g.label
				? [
						{
							kind: 'header',
							key: `group:${g.label}${g.collapsible ? ':collapsible' : ''}`,
							label: g.label,
							collapsible: g.collapsible
						} satisfies ListEntry
					]
				: []),
			...groupEntries(g)
		])
	);

	// The list renders from keys alone, and keeps the same array while they're
	// unchanged: a refresh that only updates rows' contents then doesn't rerun
	// the keyed each, whose `animate:flip` measures every row on each run.
	// Rows and project headers read their contents from `liveEntries` instead.
	let lastKeys: string[] = [];
	const listKeys = $derived.by(() => {
		const next = visibleEntries.map((e) => e.key);
		const same = next.length === lastKeys.length && next.every((key, i) => key === lastKeys[i]);
		if (!same) lastKeys = next;
		return lastKeys;
	});
	const liveEntries = $derived(new Map(visibleEntries.map((e) => [e.key, e])));

	const reducedMotion = new MediaQuery('(prefers-reduced-motion: reduce)');
	const flipDuration = $derived(reducedMotion.current ? 0 : 200);
	const fadeDuration = $derived(reducedMotion.current ? 0 : 150);

	// One request per keystroke; only the latest may set the results, so a slow
	// earlier response can't replace them (and Enter can't open a stale match).
	let searchSeq = 0;
	/** The query the shown results answer; while a newer one is loading, keys wait. */
	let resultsQuery = $state('');
	async function search() {
		const seq = ++searchSeq;
		const q = query.trim();
		if (!q) {
			searchResults = null;
			activeResultId = null;
			return;
		}
		const res = await fetch(`/api/conversations/search?q=${encodeURIComponent(q)}`);
		if (!res.ok) return;
		const data = (await res.json()) as {
			conversations: Conversation[];
			matches?: Record<string, SearchMatch>;
		};
		if (seq !== searchSeq) return;
		searchResults = data.conversations;
		searchMatchesById = data.matches ?? {};
		searchTerms = queryTerms(q);
		resultsQuery = q;
		activeResultId = null;
	}

	function clearSearch() {
		searchSeq++;
		query = '';
		searchResults = null;
		searchMatchesById = {};
		searchTerms = [];
		activeResultId = null;
	}

	// ↑/↓ move through the search results and Enter opens the highlighted one
	// (or the first), while focus stays in the search box (`activeResultId`, above).
	// The highlight is only a ring, so screen readers hear which result it moved to.
	// Results in the order they're shown (grouped like the list).
	const shownResults = $derived(
		searchResults ? visibleEntries.flatMap((e) => (e.kind === 'row' ? [e.conversation] : [])) : []
	);
	/** Every row on screen: the list (or search results) plus any open shelves. */
	const shownRows = $derived(
		searchResults
			? shownResults
			: [
					...visibleEntries.flatMap((e) => (e.kind === 'row' ? [e.conversation] : [])),
					...(filter === 'all' && settledOpen ? (settledItems ?? []) : [])
				]
	);
	const allShownSelected = $derived(
		shownRows.length > 0 && shownRows.every((c) => selected.has(c.id))
	);

	const activeResultAnnouncement = $derived.by(() => {
		const index = shownResults.findIndex((c) => c.id === activeResultId);
		const c = shownResults[index];
		return c ? `${displayTitle(c)}, ${index + 1} of ${shownResults.length}` : '';
	});
	let listEl = $state<HTMLElement | null>(null);

	function onSearchKeydown(event: KeyboardEvent) {
		if (event.isComposing) return;
		// Esc clears the search here; it never reaches the chat (which would stop a reply).
		if (event.key === 'Escape' && !event.shiftKey && query) {
			event.preventDefault();
			clearSearch();
			return;
		}
		if (!searchResults || resultsQuery !== query.trim()) return;
		if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
		const ids = shownResults.map((c) => c.id);
		if (ids.length === 0) return;
		const index = activeResultId ? ids.indexOf(activeResultId) : -1;
		if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
			event.preventDefault();
			const step = event.key === 'ArrowDown' ? 1 : -1;
			const next = index === -1 ? (step === 1 ? 0 : ids.length - 1) : index + step;
			activeResultId = ids[(next + ids.length) % ids.length];
			listEl
				?.querySelector(`a[data-conversation-id="${CSS.escape(activeResultId)}"]`)
				?.scrollIntoView({ block: 'nearest' });
		} else if (event.key === 'Enter') {
			event.preventDefault();
			void goto(resolve(`/chat/${activeResultId ?? ids[0]}`)).then(() => onopenresult?.());
			handleNavigate();
		}
	}

	async function newChat() {
		clearSearch();
		goto(resolve('/'));
	}

	async function setSettled(c: Conversation, settled: boolean, undo?: { repin: boolean }) {
		const res = await fetch(`/api/conversations/${c.id}/settle`, {
			method: settled ? 'POST' : 'DELETE'
		});
		if (!res.ok) {
			toast.error(settled ? 'Failed to settle conversation' : 'Failed to un-settle conversation');
			return;
		}
		// Settling unpins, so undoing a settle restores the pin.
		if (undo?.repin) await fetch(`/api/conversations/${c.id}/pin`, { method: 'POST' });
		await invalidateAll();
		await refreshSettled();
		if (undo) return;
		const repin = settled && c.pinned;
		toast.success(settled ? 'Conversation settled' : 'Conversation un-settled', {
			action: { label: 'Undo', onClick: () => void setSettled(c, !settled, { repin }) }
		});
	}

	function displayTitle(c: Conversation): string {
		return c.title || (c.coding ? 'New task' : 'New chat');
	}

	/** Second line of a chat row: the model it talks to, without the vendor prefix. */
	function chatSource(c: Conversation): string {
		return c.modelId?.split('/').pop() ?? '';
	}

	function settledTitle(c: Conversation): string {
		const title = displayTitle(c);
		if (c.settledAt === null) return title;
		const age = formatAge(Date.now() - c.settledAt);
		const ago = age === '<1m' ? 'just now' : `${age} ago`;
		if (c.settledReason !== 'auto') return `${title}\nSettled ${ago}`;
		const after = autoSettleDays > 0 ? ` after ${autoSettleDays} days` : '';
		return `${title}\nAuto-settled${after} of inactivity · ${ago}`;
	}

	/** A row's status pill: its words, their colour and the pill's tint. */
	type RowStatus = { label: string; tone: string; tint: string };

	/** What a seen (idle) coding task last ended in; a plain finished task says nothing. */
	const IDLE_CODING_STATUS: Partial<Record<CodingTaskStatus, RowStatus>> = {
		draft: { label: 'Draft', tone: 'text-muted-foreground', tint: 'bg-muted' },
		failed: { label: 'Failed', tone: 'text-destructive', tint: 'bg-destructive/10' },
		interrupted: { label: 'Stopped', tone: 'text-muted-foreground', tint: 'bg-muted' }
	};

	/**
	 * One inbox-style state for every row, chat or coding task. Anything but
	 * `working`, `waiting` and `idle` asks the user to look at the conversation.
	 */
	type RowState = 'working' | 'waiting' | 'needs-you' | 'failed' | 'unread' | 'idle';

	/** The status pill at the end of a row's second line, in the same tone as its mark. */
	function rowStatus(c: Conversation, state: RowState): RowStatus | null {
		switch (state) {
			case 'working':
				return { label: 'Working', tone: 'text-info-foreground', tint: 'bg-info/10' };
			case 'waiting':
				return { label: 'Waiting', tone: 'text-muted-foreground', tint: 'bg-muted' };
			case 'needs-you':
				return { label: 'Needs you', tone: 'text-warning-foreground', tint: 'bg-warning/15' };
			case 'failed':
				return { label: 'Failed', tone: 'text-destructive', tint: 'bg-destructive/10' };
			case 'unread':
				return {
					label: c.coding ? 'Done' : 'New reply',
					tone: 'text-success-foreground',
					tint: 'bg-success/10'
				};
			case 'idle':
				return c.coding ? (IDLE_CODING_STATUS[c.coding.status] ?? null) : null;
		}
	}

	function rowState(c: Conversation): RowState {
		const status = c.coding?.status;
		// A question or approval blocks the agent mid-run, so its reply stream is
		// still open: the wait for you outranks "working". An agent run that asked
		// a question waits the same way.
		if (status === 'awaiting_input' || c.agentRun?.status === 'awaiting_input') return 'needs-you';
		if (
			activeChats.has(c.id) ||
			serverActiveChats.has(c.id) ||
			status === 'running' ||
			status === 'starting'
		)
			return 'working';
		// The run ended, but the agent picks up again once its background work
		// (a delegated task, a watched pull request) reports back: not done yet.
		if (status === 'waiting') return 'waiting';
		// Failures, like replies, stop asking for attention once they've been seen.
		// The open chat marks itself read, so its marker is hidden meanwhile,
		// unless the user just marked it unread from here.
		const unread =
			unreadIds.includes(c.id) &&
			(page.url.pathname !== `/chat/${c.id}` || markedUnread.id === c.id);
		if (!unread) return 'idle';
		return status === 'failed' || failedUnreadIds.includes(c.id) ? 'failed' : 'unread';
	}

	function rowTitle(c: Conversation, state: RowState): string {
		const title =
			c.settledAt !== null
				? settledTitle(c)
				: isSnoozed(c)
					? `${displayTitle(c)}\nSnoozed until ${formatSnoozeTime(c.snoozedUntil!)}`
					: displayTitle(c);
		const details = [
			c.coding ? 'Coding task' : null,
			c.coding ? c.coding.projectTitle : chatSource(c),
			state === 'waiting' ? WAITING_HINT : rowStatus(c, state)?.label
		].filter(Boolean);
		return details.length ? `${title}\n${details.join(' · ')}` : title;
	}

	let menuOpenId = $state<string | null>(null);
	/** Where a right-click opened the row menu; null anchors it to its "⋯" button. */
	let menuAnchor = $state<{ getBoundingClientRect: () => DOMRect } | null>(null);
	const finePointer = new MediaQuery('(pointer: fine)');

	/** Desktop right-click on a row: its "⋯" menu, at the cursor, instead of the browser's. */
	function openRowMenuAt(e: MouseEvent, c: Conversation) {
		if (selecting || !finePointer.current) return;
		e.preventDefault();
		// A menu is already open: this right-click just dismisses it, like a click outside.
		if (menuOpenId !== null) {
			closeRowMenu();
			return;
		}
		// A keyboard-opened context menu has no cursor position: fall back to the row.
		const row = e.currentTarget as HTMLElement;
		const keyboard = e.clientX === 0 && e.clientY === 0;
		const { clientX: x, clientY: y } = e;
		menuAnchor = keyboard
			? row
			: { getBoundingClientRect: () => DOMRect.fromRect({ x, y, width: 0, height: 0 }) };
		menuOpenId = c.id;
	}

	function closeRowMenu() {
		menuOpenId = null;
		menuAnchor = null;
	}

	/** Bits UI only dismisses menus on a left click outside; a right-click anywhere else closes it too. */
	function onWindowContextMenu(e: MouseEvent) {
		if (e.defaultPrevented || menuOpenId === null) return;
		if (e.target instanceof Element && e.target.closest('[data-slot="dropdown-menu-content"]'))
			return;
		e.preventDefault();
		closeRowMenu();
	}

	async function togglePin(id: string) {
		await fetch(`/api/conversations/${id}/pin`, { method: 'POST' });
		await invalidateAll();
	}

	$effect(() => {
		// Reopening the chat later reads it again.
		if (markedUnread.id !== null && markedUnread.id !== currentId) markedUnread.id = null;
	});

	async function setRead(c: Conversation, read: boolean) {
		if (!(await setConversationRead(c.id, read, currentId))) {
			toast.error(read ? 'Failed to mark as read' : 'Failed to mark as unread');
			return;
		}
		await invalidateAll();
	}

	function openRename(c: Conversation) {
		renameTarget = c;
		renameText = c.title;
	}

	async function submitRename(event: SubmitEvent) {
		event.preventDefault();
		if (!renameTarget) return;
		await fetch(`/api/conversations/${renameTarget.id}`, {
			method: 'PATCH',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ title: renameText.trim() })
		});
		renameTarget = null;
		await invalidateAll();
	}

	async function confirmDelete() {
		if (!deleteTarget) return;
		const id = deleteTarget.id;
		deleteTarget = null;
		const res = await fetch(`/api/conversations/${id}`, { method: 'DELETE' });
		if (res.ok) {
			forgetConversation(id);
			toast.success('Conversation deleted');
			if (currentId === id) await goto(resolve('/'));
			await invalidateAll();
		} else {
			toast.error('Failed to delete conversation');
		}
	}

	// Phones: a tile's count sits inline after its label ("Skills 9"), muted.
	const tileBadge = 'max-md:ml-0 max-md:gap-1 max-md:text-[11px]';

	// A Workspace link: a row on desktop, a 4-up tile on phones.
	const isCurrent = (path: string) => page.url.pathname.startsWith(path);
	/** A destination in the desktop rail: icon over a short label. */
	function railClass(current: boolean) {
		return `relative flex w-14 flex-col items-center gap-1.5 rounded-lg py-2 text-[11px] leading-none font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring ${
			current
				? 'bg-foreground/10 font-semibold text-foreground dark:bg-foreground/15'
				: 'text-muted-foreground hover:bg-accent/50 hover:text-foreground'
		}`;
	}

	/** The rail's Inbox: back to the whole list, from the top. */
	function showInbox() {
		if (!panel) {
			oninbox?.();
			return;
		}
		clearSearch();
		filter = 'all';
		listEl?.scrollTo({ top: 0, behavior: reducedMotion.current ? 'auto' : 'smooth' });
	}

	function tileClass(path: string) {
		return `mb-0.5 flex items-center gap-2 rounded-md px-2 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50 max-md:mb-0 max-md:flex-col max-md:gap-1 max-md:text-xs pointer-coarse:py-2.5 ${
			isCurrent(path)
				? 'bg-accent text-accent-foreground'
				: 'text-muted-foreground hover:bg-accent/50'
		}`;
	}
</script>

{#snippet brandMark(size: string)}
	<svg
		viewBox="0 0 24 24"
		class="brand-icon {size} shrink-0 rounded-md bg-foreground text-background"
		aria-hidden="true"
	>
		<g
			transform="translate(3.5 3.5) scale(0.7083)"
			fill="none"
			stroke="currentColor"
			stroke-width="2.4"
			stroke-linecap="round"
			stroke-linejoin="round"
		>
			<path d="M5.5 6.5l5 5.5-5 5.5" />
			<path class="brand-cursor" d="M12.5 18h6" />
		</g>
	</svg>
{/snippet}

{#snippet privateMark()}
	<span class="inline-flex shrink-0 text-muted-foreground" title="Private chat">
		<LockIcon class="size-3" aria-hidden="true" />
		<span class="sr-only">, Private chat</span>
	</span>
{/snippet}

<!-- The mark in a status pill, for the states that lead a row. -->
{#snippet statusMark(state: RowState)}
	{#if state === 'working'}
		<!-- Synced so every working row's spinner turns together. -->
		<span class="flex animate-spin motion-reduce:hidden" {@attach syncAnimation}>
			<LoaderCircleIcon class="size-3" strokeWidth={2.5} />
		</span>
		<!-- A frozen spinner looks broken; reduced motion gets a still mark. -->
		<CircleDotDashedIcon class="hidden size-3 motion-reduce:block" strokeWidth={2.5} />
	{:else if state === 'waiting'}
		<WaitingMark />
	{:else if state === 'needs-you'}
		<CircleAlertIcon class="size-3" strokeWidth={2.5} />
	{:else if state === 'failed'}
		<TriangleAlertIcon class="size-3" strokeWidth={2.5} />
	{:else}
		<span class="size-1.5 rounded-full bg-current"></span>
	{/if}
{/snippet}

<!-- A project with several tasks: its name over their rows. Folded, it reads as a
     row itself, with the tasks' titles as its second line. -->
{#snippet projectHeader(project: string, items: Conversation[])}
	{@const open = !foldedProjects.has(project)}
	<!-- What's going on in it, the most telling first: that one gets the pill. -->
	{@const activity = PROJECT_STATES.map(({ state, word }) => ({
		state,
		word,
		tasks: items.filter((c) => rowState(c) === state)
	})).filter((a) => a.tasks.length > 0)}
	{@const counts = activity.map((a) => `${a.tasks.length} ${a.word}`)}
	{@const lead = activity.at(0)}
	{@const status = lead ? rowStatus(lead.tasks[0], lead.state) : null}
	{@const starts =
		lead?.state === 'working' ? lead.tasks.flatMap((c) => c.coding?.runStartedAt ?? []) : []}
	{@const newest = Math.max(...items.map(activityAt))}
	{@const holdsCurrent = !open && items.some((c) => c.id === currentId)}
	<button
		type="button"
		class="group/project flex w-full items-start gap-2.5 rounded-md px-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring {open
			? 'pt-2.5 pb-0.5 text-[13px] text-foreground/75 hover:text-foreground pointer-coarse:py-2.5'
			: 'mb-1 py-2.5 text-sm text-foreground/85 hover:text-foreground dark:text-foreground/80'} {holdsCurrent &&
		!selecting
			? 'bg-accent text-accent-foreground dark:bg-foreground/10'
			: 'hover:bg-accent/50'}"
		data-project-toggle
		aria-expanded={open}
		aria-label={[
			project,
			`${items.length} tasks`,
			...counts,
			...(open ? [] : items.map(displayTitle))
		].join(', ')}
		title={[[project, ...counts].join(' · '), ...(open ? [] : items.map(displayTitle))].join('\n')}
		onclick={() => toggleProject(project)}
	>
		<span
			class="{open
				? 'mt-0.5'
				: 'mt-[3px]'} shrink-0 text-muted-foreground group-hover/project:text-foreground"
			aria-hidden="true"
		>
			{#if open}<FolderOpenIcon class="size-3.5" />{:else}<FolderIcon class="size-3.5" />{/if}
		</span>
		<span class="flex min-w-0 flex-1 flex-col">
			<span class="flex min-w-0 items-center gap-1.5">
				<span class="min-w-0 truncate leading-5">{project}</span>
				<span
					class="min-w-4 shrink-0 rounded-full bg-foreground/10 px-1 text-center text-[11px] leading-4 font-medium text-foreground/85 tabular-nums"
					>{items.length}</span
				>
				<!-- By the name, so the right edge stays the rows' status column. -->
				<ChevronRightIcon
					class="size-3.5 shrink-0 text-muted-foreground transition-transform group-hover/project:text-foreground motion-reduce:transition-none {open
						? 'rotate-90'
						: ''}"
					aria-hidden="true"
				/>
				{#if !open && lead && status}
					<span
						class="ml-auto inline-flex shrink-0 items-center gap-1 rounded-full px-1.5 text-[11px] leading-[18px] font-medium max-md:text-xs {status.tint} {status.tone}"
						aria-hidden="true"
					>
						<span class="flex size-3 items-center justify-center">
							{@render statusMark(lead.state)}
						</span>
						{status.label}
						<!-- The longest run speaks for the project. -->
						{#if starts.length > 0}
							<CodingRunTimer startedAt={Math.min(...starts)} dot={false} coarse />
						{/if}
					</span>
				{:else if !open}
					<time
						class="ml-auto shrink-0 pl-2 text-xs text-muted-foreground tabular-nums"
						datetime={new Date(newest).toISOString()}>{formatListTime(newest)}</time
					>
				{/if}
			</span>
			{#if !open}
				<span class="mt-1 flex min-w-0 text-xs leading-4 text-muted-foreground">
					<span class="min-w-0 truncate"
						>{items.map((c) => titleInProject(displayTitle(c), project)).join(' · ')}</span
					>
					<!-- What the pill leaves out. -->
					{#if counts.length > 1}
						<span class="shrink-0 pl-2 text-foreground/75 tabular-nums"
							>{counts.slice(1).join(' · ')}</span
						>
					{/if}
				</span>
			{/if}
		</span>
	</button>
{/snippet}

{#snippet row(c: Conversation, project?: string, nested?: Nesting)}
	{@const snoozedUntil = isSnoozed(c) ? c.snoozedUntil : null}
	<!-- Snoozed rows are put away for now, like settled ones: quiet until they wake. -->
	{@const settled = c.settledAt !== null || snoozedUntil !== null}
	{@const state = rowState(c)}
	{@const attention =
		!settled && (state === 'needs-you' || state === 'failed' || state === 'unread')}
	{@const status = rowStatus(c, state)}
	{@const leads = state === 'working' || state === 'waiting' || attention}
	<!-- Under a project's header the project goes without saying. -->
	{@const source = project ? '' : c.coding ? c.coding.projectTitle : chatSource(c)}
	<!-- In search results: the query's words marked in the title, and when only a
	     message matched, a snippet of it, so every result shows why it's there. -->
	{@const titleParts = searchResults ? highlightTerms(displayTitle(c), searchTerms) : null}
	{@const match = searchResults ? searchMatchesById[c.id] : undefined}
	{@const snippet = match && !titleParts?.some((p) => p.hit) ? match : undefined}
	{@const matchCount = match && match.count > 1 ? match.count : 0}
	<!-- The newest message says what the row is about; without one, where it runs. A
	     search result that matched in a message shows that message instead, so the
	     line below keeps to where it runs. -->
	{@const summary = snippet ? source : c.preview || source}
	<!-- The type icon takes the title's emphasis: full strength on rows that need you. -->
	{@const iconTone =
		attention || c.id === currentId
			? ''
			: settled
				? 'text-muted-foreground'
				: 'text-muted-foreground group-focus-within:text-foreground group-hover:text-foreground'}
	{@const runStartedAt =
		state !== 'working'
			? null
			: c.coding
				? c.coding.runStartedAt
				: (serverActiveChats.get(c.id) ?? null)}
	<!-- Right-click is a mouse shortcut: keyboards reach the same menu through its "⋯" button. -->
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div
		class="group relative mb-1 flex w-full items-start rounded-md text-sm {rowHighlight(
			c.id
		)} {settled && c.id !== currentId ? 'text-muted-foreground' : ''} {searchResults &&
		c.id === activeResultId
			? 'ring-2 ring-ring/50'
			: ''}"
		oncontextmenu={(e) => openRowMenuAt(e, c)}
	>
		{#if selecting}
			{@render selectBox(c, 'mt-1.5')}
		{/if}
		<a
			href={resolve(`/chat/${c.id}`)}
			data-conversation-id={c.id}
			class="flex min-w-0 flex-1 items-start gap-2.5 rounded-md px-2 py-2.5 outline-none focus-visible:ring-2 focus-visible:ring-ring"
			title={rowTitle(c, state)}
			onclick={(e) => onRowClick(e, c)}
		>
			{#if nested}
				<!-- A line down from the project's folder, in place of the type icon. -->
				<span class="relative w-3.5 shrink-0 self-stretch" aria-hidden="true">
					<span
						class="absolute -top-3.5 left-1/2 w-px -translate-x-1/2 bg-foreground/25 {nested ===
						'last'
							? 'bottom-0'
							: '-bottom-2.5'}"
					></span>
				</span>
				<span class="sr-only">Coding task:</span>
			{:else if c.coding}
				<CodeIcon class="mt-[3px] size-3.5 shrink-0 {iconTone}" aria-hidden="true" />
				<span class="sr-only">Coding task:</span>
			{:else if c.origin === 'dispatch'}
				<!-- Started by an agent run rather than by you. -->
				<BotIcon class="mt-[3px] size-3.5 shrink-0 {iconTone}" aria-hidden="true" />
				<span class="sr-only">Agent chat:</span>
			{:else if c.hasBoard}
				<LayoutDashboardIcon class="mt-[3px] size-3.5 shrink-0 {iconTone}" aria-hidden="true" />
				<span class="sr-only">Canvas:</span>
			{:else}
				<MessageCircleIcon class="mt-[3px] size-3.5 shrink-0 {iconTone}" aria-hidden="true" />
				<span class="sr-only">Chat:</span>
			{/if}
			<!-- Chats and coding tasks share one layout, as a mail inbox does: the title and
			     when it last changed, then the newest message (or where it runs: project or
			     model) with its status as a pill at the end. -->
			<span class="flex min-w-0 flex-1 flex-col">
				<span class="flex min-w-0 items-center gap-1">
					<span
						class="min-w-0 truncate leading-5 {attention
							? 'font-semibold'
							: state === 'idle' && !settled && c.id !== currentId && !selected.has(c.id)
								? 'text-foreground/85 group-focus-within:text-foreground group-hover:text-foreground dark:text-foreground/80'
								: ''}"
						>{#if titleParts}{@render highlighted(titleParts)}{:else}{project
								? titleInProject(displayTitle(c), project)
								: displayTitle(c)}{/if}</span
					>
					{#if showPrivate && c.private}
						{@render privateMark()}
					{/if}
					<span class="sr-only">,</span>
					{#if status}
						<!-- While something is going on, its status takes the time's place, so the preview
					     below keeps the row's full width. Settled and snoozed rows are put away:
					     their words stay, without the colour. -->
						<span
							class="ml-auto inline-flex shrink-0 items-center gap-1 rounded-full px-1.5 text-[11px] leading-[18px] font-medium max-md:text-xs {settled
								? 'bg-muted text-muted-foreground'
								: `${status.tint} ${status.tone}`}"
						>
							{#if leads && !settled}
								<span class="flex size-3 items-center justify-center" aria-hidden="true">
									{@render statusMark(state)}
								</span>
							{/if}
							{status.label}
							{#if runStartedAt}
								<span aria-hidden="true">
									<CodingRunTimer startedAt={runStartedAt} dot={false} coarse />
								</span>
							{/if}
						</span>
					{:else}
						<time
							class="ml-auto shrink-0 pl-2 text-xs text-muted-foreground tabular-nums"
							datetime={new Date(activityAt(c)).toISOString()}>{formatListTime(activityAt(c))}</time
						>
					{/if}
				</span>
				{#if snippet}
					<span class="mt-1 line-clamp-2 text-xs leading-4 text-foreground/75">
						<span class="sr-only">, matched:</span>
						{#if snippet.role === 'user'}<span class="font-medium text-muted-foreground"
								>You:&#32;</span
							>{/if}{@render highlighted(snippet.snippet)}
					</span>
				{/if}
				<!-- Nothing to say (no message, model or status on record): one line. -->
				{#if summary || status || snoozedUntil || matchCount || c.coding?.pullRequest}
					<span
						class="mt-1 flex min-w-0 items-center gap-1 text-xs leading-4 text-muted-foreground"
					>
						<span class="sr-only">,</span>
						{#if snoozedUntil}
							<!-- When it comes back leads: that's what a snoozed row is about. -->
							<span class="inline-flex shrink-0 items-center gap-1">
								<AlarmClockIcon class="size-3" strokeWidth={2.5} aria-hidden="true" />
								<span class="sr-only">Snoozed until</span>
								{formatSnoozeTime(snoozedUntil)}
							</span>
							{#if summary}<span class="shrink-0" aria-hidden="true">·</span>{/if}
						{/if}
						{#if summary}<span class="min-w-0 truncate">{summary}</span>{/if}
						{#if matchCount}
							<span class="ml-auto shrink-0 pl-2 tabular-nums">
								<span class="sr-only">,</span>
								{matchCount} matches
							</span>
						{/if}
						{#if c.coding?.pullRequest}
							<span class="ml-auto flex shrink-0 items-center pl-2">
								{#if c.coding?.pullRequest}
									{@const prState = c.coding.pullRequest.state}
									{@const prLabel = prState
										? `Pull request ${CODING_PR_STATE_STYLE[prState].label.toLowerCase()}`
										: 'Has a pull request'}
									<span class="inline-flex items-center" title={prLabel}>
										<!-- Muted so it never reads as a second status mark; its shape still tells the state. -->
										<PullRequestIcon state={prState} class="size-3 text-muted-foreground!" />
										<span class="sr-only">{prLabel},</span>
									</span>
								{/if}
							</span>
						{/if}
					</span>
				{/if}
			</span>
		</a>
		{#if searchResults && settled}
			<span
				class="mt-2 mr-1 shrink-0 rounded border px-1 text-[10px] leading-4 text-muted-foreground group-hover:hidden"
				>{snoozedUntil !== null ? 'Snoozed' : 'Settled'}</span
			>
		{/if}
		{#if !selecting}
			{@render rowActions(c, state, 'mt-1.5 pointer-coarse:mt-0.5')}
		{/if}
	</div>
{/snippet}

<!-- Settled rows are put away: one quiet line each, with how long ago they were settled. -->
{#snippet settledRow(c: Conversation)}
	{@const state = rowState(c)}
	{@const status = state === 'idle' ? null : rowStatus(c, state)}
	{@const current = c.id === currentId}
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div
		class="group mb-0.5 flex w-full items-center rounded-md text-sm {rowHighlight(c.id)} {current &&
		!selecting
			? ''
			: 'text-muted-foreground hover:text-foreground/85'}"
		oncontextmenu={(e) => openRowMenuAt(e, c)}
	>
		{#if selecting}
			{@render selectBox(c, '')}
		{/if}
		<a
			href={resolve(`/chat/${c.id}`)}
			data-conversation-id={c.id}
			class="flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1 outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:py-2.5"
			title={rowTitle(c, state)}
			onclick={(e) => onRowClick(e, c)}
		>
			{#if c.coding}
				<CodeIcon class="size-3.5 shrink-0" aria-hidden="true" />
				<span class="sr-only">Coding task:</span>
			{:else if c.origin === 'dispatch'}
				<BotIcon class="size-3.5 shrink-0" aria-hidden="true" />
				<span class="sr-only">Agent chat:</span>
			{:else if c.hasBoard}
				<LayoutDashboardIcon class="size-3.5 shrink-0" aria-hidden="true" />
				<span class="sr-only">Canvas:</span>
			{:else}
				<MessageCircleIcon class="size-3.5 shrink-0" aria-hidden="true" />
				<span class="sr-only">Chat:</span>
			{/if}
			<span class="flex min-w-0 flex-1 items-center gap-1">
				<span class="min-w-0 truncate leading-5">{displayTitle(c)}</span>
				{#if showPrivate && c.private}
					{@render privateMark()}
				{/if}
			</span>
			<!-- Put away, but still worth a look: a small mark in the status's tone. -->
			{#if status}
				<span class="flex size-3 shrink-0 items-center justify-center {status.tone}">
					<span class="size-1.5 rounded-full bg-current" aria-hidden="true"></span>
					<span class="sr-only">, {status.label}</span>
				</span>
			{/if}
			{#if c.settledAt !== null}
				{@const age = formatAge(Date.now() - c.settledAt)}
				<span
					class="shrink-0 text-xs text-muted-foreground tabular-nums group-focus-within:hidden group-hover:hidden pointer-coarse:hidden {menuOpenId ===
					c.id
						? 'hidden'
						: ''}"
				>
					{#if age === '<1m'}
						<span class="sr-only">, settled just</span> now
					{:else}
						<span class="sr-only">, settled</span>
						{age}
						<span class="sr-only">ago</span>
					{/if}
				</span>
			{/if}
		</a>
		{#if !selecting}
			{@render rowActions(c, state, '')}
		{/if}
	</div>
{/snippet}

<!-- Search text with the matched words marked: a tint plus an underline, so it isn't colour alone. -->
{#snippet highlighted(parts: HighlightSegment[])}
	{#each parts as part, i (i)}{#if part.hit}<mark
				class="rounded-[3px] bg-warning/25 px-px font-semibold text-foreground shadow-[inset_0_-2px_0_var(--color-warning)] dark:bg-warning/30"
				>{part.text}</mark
			>{:else}{part.text}{/if}{/each}
{/snippet}

<!-- A row's checkbox while picking chats. -->
{#snippet selectBox(c: Conversation, offset: string)}
	<input
		type="checkbox"
		class="{offset} ml-2 size-4 shrink-0 accent-primary"
		aria-label="Select {displayTitle(c)}"
		checked={selected.has(c.id)}
		onchange={() => toggleSelected(c)}
	/>
{/snippet}

<!-- A shelf below the groups: a hairline, then a header that reads like theirs. -->
{#snippet shelfHeader(
	label: string,
	count: number,
	open: boolean,
	controls: string,
	ontoggle: () => void
)}
	<div class="mx-2 mt-3 border-t" aria-hidden="true"></div>
	<button
		type="button"
		class="group/shelf mt-2 mb-0.5 flex w-full items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-muted-foreground outline-none hover:bg-accent/50 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:py-2"
		aria-expanded={open}
		aria-controls={controls}
		onclick={ontoggle}
	>
		{label}
		<span class="font-normal tabular-nums">{count}</span>
		<span class="sr-only">conversations</span>
		<ChevronRightIcon
			class="ml-auto size-3.5 opacity-60 transition-transform group-hover/shelf:opacity-100 motion-reduce:transition-none {open
				? 'rotate-90'
				: ''}"
			aria-hidden="true"
		/>
	</button>
{/snippet}

{#snippet rowActions(c: Conversation, state: RowState, offset: string)}
	{@const settled = c.settledAt !== null}
	<span
		class="{offset} shrink-0 gap-0.5 pr-1 group-focus-within:flex group-hover:flex pointer-coarse:flex {menuOpenId ===
		c.id
			? 'flex'
			: 'hidden'}"
	>
		<button
			class="rounded p-1 text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:hidden"
			title={settled ? 'Un-settle' : 'Settle (hide from sidebar)'}
			aria-label={settled ? 'Un-settle' : 'Settle'}
			onclick={(e) => {
				e.stopPropagation();
				void setSettled(c, !settled);
			}}
		>
			{#if settled}
				<ArchiveRestoreIcon class="size-4" />
			{:else}
				<ArchiveIcon class="size-4" />
			{/if}
		</button>
		<DropdownMenu.Root
			open={menuOpenId === c.id}
			onOpenChange={(open) => {
				menuOpenId = open ? c.id : null;
				// Opened from the "⋯" button: anchor to it, not to an earlier right-click.
				menuAnchor = null;
			}}
		>
			<DropdownMenu.Trigger>
				{#snippet child({ props })}
					<button
						{...props}
						class="rounded p-1 text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:p-2"
						title="More actions"
						aria-label="More actions"
					>
						<EllipsisIcon class="size-4" />
					</button>
				{/snippet}
			</DropdownMenu.Trigger>
			<DropdownMenu.Content
				align="start"
				class="w-44"
				customAnchor={menuOpenId === c.id ? menuAnchor : null}
			>
				<!-- Touch has no hover, so the row's Settle button is hidden there; offer it here. -->
				<DropdownMenu.Item
					class="pointer-fine:hidden"
					onSelect={() => void setSettled(c, !settled)}
				>
					{#if settled}<ArchiveRestoreIcon class="size-4" /> Un-settle{:else}<ArchiveIcon
							class="size-4"
						/> Settle{/if}
				</DropdownMenu.Item>
				{#if state !== 'working' && state !== 'waiting' && state !== 'needs-you'}
					{@const read = state === 'idle'}
					<DropdownMenu.Item onSelect={() => void setRead(c, !read)}>
						{#if read}
							<MailIcon class="size-4" /> Mark as unread
						{:else}
							<MailOpenIcon class="size-4" /> Mark as read
						{/if}
					</DropdownMenu.Item>
				{/if}
				<SnoozeMenuItems
					conversation={c}
					onchanged={() => invalidateAll()}
					oncustom={() => (snoozeTarget = c)}
				/>
				{#if !settled}
					<DropdownMenu.Item onSelect={() => void togglePin(c.id)}>
						{#if c.pinned}<PinOffIcon class="size-4" /> Unpin{:else}<PinIcon class="size-4" /> Pin{/if}
					</DropdownMenu.Item>
				{/if}
				<DropdownMenu.Item onSelect={() => openRename(c)}>
					<PencilIcon class="size-4" />
					Rename
				</DropdownMenu.Item>
				<!-- Picks several chats to act on at once. -->
				<DropdownMenu.Item onSelect={() => startSelecting(c)}>
					<ListChecksIcon class="size-4" />
					Select…
				</DropdownMenu.Item>
				<DropdownMenu.Separator />
				<DropdownMenu.Item variant="destructive" onSelect={() => (deleteTarget = c)}>
					<Trash2Icon class="size-4" />
					Delete
				</DropdownMenu.Item>
			</DropdownMenu.Content>
		</DropdownMenu.Root>
	</span>
{/snippet}

<svelte:window oncontextmenu={onWindowContextMenu} />

<!-- Phones: clip, so nothing pokes out of the closed drawer onto the page. The drawer also
     gets an opaque (pre-mixed) tint there: iOS colours the translucent status bar from a
     solid background at the top and falls back to a soft fade over a see-through one,
     which washed out the header. -->
<!-- Esc is a shortcut only: the selection bar's ✕ does the same. -->
<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<aside
	onkeydown={(e) => {
		// Unless something inside (a menu, the search box) already used it.
		if (e.key === 'Escape' && selecting && !e.defaultPrevented) {
			e.preventDefault();
			e.stopPropagation();
			cancelSelecting();
		}
	}}
	class="flex h-full w-72 shrink-0 border-r bg-muted/30 max-md:overflow-hidden max-md:bg-[color-mix(in_oklab,var(--muted)_30%,var(--background))] md:w-104"
>
	<!-- Desktop: a rail of destinations beside the inbox. Phones keep the 4-up tiles below
	     the list instead, so the drawer's width goes to conversations. -->
	<nav
		class="flex w-18 shrink-0 flex-col items-center gap-2 border-r py-3.5 max-md:hidden"
		aria-label="Workspace"
	>
		<a
			href="https://github.com/Kellojo/chatty"
			target="_blank"
			rel="noopener noreferrer"
			class="mb-2 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
			title="Chatty v{version} · GitHub repository"
		>
			{@render brandMark('size-6')}
			<span class="sr-only">Chatty v{version} on GitHub</span>
		</a>
		<!-- All chats, the new one included: a new chat starts from the Inbox panel's header. -->
		<button
			type="button"
			class={railClass(isChatContext(page.url.pathname))}
			onclick={showInbox}
			data-rail-inbox
			aria-expanded={panel}
			title={needsYouCount > 0
				? `Inbox · ${needsYouCount} need you`
				: filterCounts.unread > 0
					? `Inbox · ${filterCounts.unread} unread`
					: 'Inbox'}
		>
			<InboxIcon class="size-4" aria-hidden="true" />
			Inbox
			<!-- Solid for chats that wait on you, quiet for ones that are only unread. -->
			{#if needsYouCount > 0}
				<span
					class="absolute top-0.5 right-0.5 min-w-4 rounded-full bg-foreground px-1 text-[10px] leading-4 font-semibold text-background tabular-nums"
					><span class="sr-only">,</span>
					{needsYouCount}<span class="sr-only">need you</span></span
				>
			{:else if filterCounts.unread > 0}
				<span
					class="absolute top-0.5 right-0.5 min-w-4 rounded-full bg-background px-1 text-[10px] leading-4 font-semibold text-foreground tabular-nums ring-1 ring-border"
					><span class="sr-only">,</span>
					{filterCounts.unread}<span class="sr-only">unread</span></span
				>
			{/if}
		</button>
		<a
			href={resolve('/agents')}
			class={railClass(isCurrent('/agents'))}
			aria-current={isCurrent('/agents') ? 'page' : undefined}
			title={[
				'Agents',
				agentStats?.attention ? `${agentStats.attention} need attention` : '',
				agentStats?.running ? `${agentStats.running} running` : ''
			]
				.filter(Boolean)
				.join(' · ')}
			onclick={handleNavigate}
		>
			<BotIcon class="size-4" aria-hidden="true" />
			Agents
			<!-- A failed run or an open question outranks one that's merely running. -->
			{#if agentStats?.attention}
				<span class="absolute top-1.5 right-2.5 size-1.5 rounded-full bg-warning"></span>
				<span class="sr-only">, {agentStats.attention} need attention</span>
			{:else if agentStats?.running}
				<span
					class="absolute top-1.5 right-2.5 size-1.5 animate-pulse rounded-full bg-info motion-reduce:animate-none"
				></span>
			{/if}
			{#if agentStats?.running}
				<span class="sr-only">, {agentStats.running} running</span>
			{/if}
		</a>
		<a
			href={resolve('/memory')}
			class={railClass(isCurrent('/memory'))}
			aria-current={isCurrent('/memory') ? 'page' : undefined}
			title={memoryCount ? `Memory · ${memoryCount}` : 'Memory'}
			onclick={handleNavigate}
		>
			<BrainIcon class="size-4" aria-hidden="true" />
			Memory
		</a>
		<a
			href={resolve('/skills')}
			class={railClass(isCurrent('/skills'))}
			aria-current={isCurrent('/skills') ? 'page' : undefined}
			title={skillCount ? `Skills · ${skillCount}` : 'Skills'}
			onclick={handleNavigate}
		>
			<SparklesIcon class="size-4" aria-hidden="true" />
			Skills
		</a>
		<a
			href={resolve('/usage')}
			class={railClass(isCurrent('/usage'))}
			aria-current={isCurrent('/usage') ? 'page' : undefined}
			title={usageAlert === 'critical'
				? 'Usage · a limit is nearly used up'
				: usageAlert === 'warning'
					? 'Usage · a limit is running low'
					: 'Usage'}
			onclick={handleNavigate}
		>
			<GaugeIcon class="size-4" aria-hidden="true" />
			Usage
			{#if usageAlert && !isCurrent('/usage')}
				<span
					class="absolute top-1.5 right-2.5 size-1.5 rounded-full {usageAlert === 'critical'
						? 'bg-destructive'
						: 'bg-amber-500'}"
				></span>
				<span class="sr-only">, a limit is running low</span>
			{/if}
		</a>
		<RailLimits limits={planLimits} bind:uncovered={usageAlert} onnavigate={handleNavigate} />
		<!-- Keys and Settings are about the app, not places to work in. -->
		<div class="mb-2 h-px w-10 bg-border" aria-hidden="true"></div>
		<!-- Touch screens have no keyboard to use them with. -->
		<button
			type="button"
			class="{railClass(false)} pointer-coarse:hidden"
			onclick={onshowshortcuts}
			title="Keyboard shortcuts ({shortcutLabel('show-shortcuts')})"
		>
			<KeyboardIcon class="size-4" aria-hidden="true" />
			Keys
		</button>
		<!-- Sign out lives in Settings → Account, as on phones. -->
		<a
			href={resolve('/settings/account')}
			class={railClass(isCurrent('/settings'))}
			aria-current={isCurrent('/settings') ? 'page' : undefined}
			aria-label="Settings and account ({user.name})"
			title="Settings · {user.email}"
			onclick={handleNavigate}
		>
			<span class="relative">
				<UserAvatar
					name={user.name}
					image={user.image}
					class="size-7 text-[11px] text-foreground ring-1 ring-border"
				/>
			</span>
			Settings
		</a>
	</nav>
	<!-- Desktop: hidden away from chats, where the page takes its room (the layout narrows
	     the sidebar to the rail); invisible only once that slide has finished. -->
	<div
		data-inbox-panel
		class={[
			'flex min-w-0 flex-1 flex-col',
			!panel && 'transition-[visibility] duration-200 md:invisible'
		]}
	>
		<div
			class="flex items-center justify-between gap-2 p-3 pt-[calc(0.75rem+var(--safe-top))] max-md:pt-[calc(0.25rem+var(--safe-top))]"
		>
			<h2 class="px-1 text-sm font-semibold max-md:hidden">Inbox</h2>
			<div class="flex min-w-0 items-center gap-2 md:hidden">
				{@render brandMark('size-5')}
				<a
					href="https://github.com/Kellojo/chatty"
					target="_blank"
					rel="noopener noreferrer"
					class="px-1 text-sm font-semibold hover:underline"
					title="GitHub repository"
				>
					Chatty
				</a>
				<span class="text-xs text-muted-foreground">v{version}</span>
			</div>
			<!-- Desktop: the same panel icon as the floating "open sidebar" button, so the pair reads
		     as one toggle. Phones: the full-screen drawer closes with an X. -->
			<Button
				variant="ghost"
				size="icon-sm"
				bind:ref={closeButton}
				onclick={() => onclose()}
				aria-label={isMobile.current ? 'Close sidebar' : 'Hide inbox'}
				title="{isMobile.current ? 'Close sidebar' : 'Hide inbox'} ({shortcutLabel(
					'toggle-sidebar'
				)})"
			>
				<XIcon class="size-[18px] md:hidden" strokeWidth={1.75} />
				<PanelLeftIcon class="size-4 max-md:hidden" strokeWidth={1.75} />
			</Button>
		</div>

		<div class="flex items-center gap-1 px-3 pb-2">
			<div class="relative min-w-0 flex-1">
				<Input
					bind:ref={searchInput}
					placeholder="Search conversations…"
					title="Search conversations"
					bind:value={query}
					oninput={search}
					onkeydown={onSearchKeydown}
					onblur={() => (activeResultId = null)}
					aria-describedby="search-hint"
					class="h-8 pr-8 text-sm md:pr-3 pointer-coarse:h-10 pointer-coarse:pr-11"
				/>
				<span id="search-hint" class="sr-only"
					>Up and down arrows move through the results; Enter opens one.</span
				>
				<span class="sr-only" aria-live="polite">{activeResultAnnouncement}</span>
				<button
					type="button"
					class="absolute top-1/2 right-1 -translate-y-1/2 rounded-full bg-primary p-1 text-primary-foreground transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none md:hidden pointer-coarse:p-2"
					onclick={() => {
						newChat();
						handleNavigate();
					}}
					title="New chat ({shortcutLabel('new-chat')})"
					aria-label="New chat"
				>
					<PlusIcon class="size-4" />
				</button>
			</div>
			<!-- Phones start a chat from the + in the search box instead. Same fill as the search
			     field, so the two read as one control group. -->
			<Button
				variant="ghost"
				size="icon-sm"
				class="bg-input/50 max-md:hidden dark:bg-input/50 dark:hover:bg-input"
				onclick={() => {
					newChat();
					handleNavigate();
				}}
				aria-label="New chat"
				title="New chat ({shortcutLabel('new-chat')})"
			>
				<SquarePenIcon class="size-4" strokeWidth={1.75} />
			</Button>
		</div>
		<!-- Only once there's something to narrow to: a lone "All" chip filters nothing. -->
		{#if !searchResults && (filter !== 'all' || filterCounts.unread > 0 || filterCounts.later > 0)}
			<!-- Phones: each chip keeps a 44px tap target around its 36px pill. -->
			<div
				class="flex shrink-0 [scrollbar-width:none] items-center gap-1 overflow-x-auto px-3 pb-2 pointer-coarse:gap-1.5 pointer-coarse:pb-1"
				role="group"
				aria-label="Show"
			>
				{#each FILTERS.filter((f) => f.id === 'all' || f.id === filter || filterCounts[f.id] > 0) as f (f.id)}
					{@const count = filterCounts[f.id]}
					{@const on = filter === f.id}
					<button
						type="button"
						class="group/chip shrink-0 outline-none max-md:py-1"
						aria-pressed={on}
						onclick={() => (filter = f.id)}
					>
						<span
							class="inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-xs font-medium transition-colors group-focus-visible/chip:ring-2 group-focus-visible/chip:ring-ring motion-reduce:transition-none max-md:h-9 max-md:px-3.5 max-md:text-[13px] {on
								? 'bg-foreground text-background'
								: 'text-muted-foreground ring-1 ring-border ring-inset group-hover/chip:bg-accent/50 group-hover/chip:text-foreground'}"
						>
							{#if f.id === 'later'}
								<AlarmClockIcon class="size-3" strokeWidth={2.25} aria-hidden="true" />
							{/if}
							{f.label}
							{#if count > 0}
								<span class="font-normal tabular-nums {on ? 'opacity-70' : 'text-muted-foreground'}"
									>{count}</span
								>
							{/if}
						</span>
					</button>
				{/each}
			</div>
		{/if}
		{#if selecting}
			<div
				class="mx-3 mb-1 flex items-center gap-0.5 rounded-md border bg-background py-1 pr-1 pl-[3px] text-sm"
				role="toolbar"
				aria-label="Selected chats"
			>
				<!-- Lines up with the rows' checkboxes below. -->
				<input
					type="checkbox"
					class="mr-2 size-4 shrink-0 accent-primary"
					aria-label={allShownSelected ? 'Deselect all' : 'Select all shown'}
					title={allShownSelected ? 'Deselect all' : 'Select all shown'}
					checked={allShownSelected}
					indeterminate={selected.size > 0 && !allShownSelected}
					onchange={toggleSelectAll}
				/>
				<span
					class="min-w-0 flex-1 truncate text-[13px] whitespace-nowrap tabular-nums"
					aria-live="polite"
				>
					{selected.size === 0 ? 'Select chats' : `${selected.size} selected`}
				</span>
				<Button
					variant="ghost"
					size="icon-sm"
					class="size-7 text-foreground"
					title={selected.size > 0 && unreadSelected.length === 0
						? 'Nothing unread selected'
						: 'Mark as read'}
					aria-label="Mark selected as read"
					disabled={unreadSelected.length === 0 || bulkBusy}
					onclick={() => void bulkMarkRead()}
				>
					<MailOpenIcon />
				</Button>
				<Button
					variant="ghost"
					size="icon-sm"
					class="size-7 text-foreground"
					title="Settle"
					aria-label="Settle selected"
					disabled={unsettled.length === 0 || bulkBusy}
					onclick={() => void bulkSettle()}
				>
					<ArchiveIcon />
				</Button>
				{#if canMakePrivate}
					<Button
						variant="ghost"
						size="icon-sm"
						class="size-7 text-foreground"
						title={selected.size > 0 && privatable.length === 0
							? 'Coding tasks and chats that are already private are skipped'
							: privatable.length < selected.size
								? `Make ${privatable.length} of ${selected.size} private… (coding tasks and private chats are skipped)`
								: 'Make private…'}
						aria-label="Make selected private"
						disabled={privatable.length === 0 || bulkBusy}
						onclick={() => (makePrivateTargets = privatable)}
					>
						<LockIcon />
					</Button>
				{/if}
				<!-- Set apart from the safe actions: a hairline, then the destructive one. -->
				<span class="mx-0.5 h-4 w-px shrink-0 bg-border" aria-hidden="true"></span>
				<Button
					variant="ghost"
					size="icon-sm"
					class="size-7 text-destructive hover:bg-destructive/10 hover:text-destructive"
					title="Delete…"
					aria-label="Delete selected"
					disabled={selected.size === 0 || bulkBusy}
					onclick={() => (bulkDeleting = true)}
				>
					<Trash2Icon />
				</Button>
				<Button
					variant="ghost"
					size="icon-sm"
					class="ml-1 size-7 text-foreground"
					title="Cancel (Esc)"
					aria-label="Cancel selection"
					onclick={cancelSelecting}
				>
					<XIcon />
				</Button>
			</div>
		{/if}
		<nav
			bind:this={listEl}
			class="flex-1 overflow-y-auto [mask-image:linear-gradient(to_bottom,black_calc(100%-1.5rem),transparent)] px-2 pb-6"
		>
			{#each listKeys as key (key)}
				{@const entry = liveEntries.get(key)}
				<div
					animate:flip={{ duration: flipDuration, easing: cubicOut }}
					transition:fade={{ duration: fadeDuration }}
				>
					{#if entry?.kind === 'header' && entry.collapsible}
						<button
							type="button"
							class="group/working mt-2.5 flex w-full items-center gap-1.5 rounded-md px-2 pt-1.5 pb-1.5 text-xs font-semibold text-foreground/55 outline-none hover:bg-accent/50 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:py-2"
							data-group-toggle
							aria-expanded={workingOpen}
							onclick={toggleWorking}
						>
							{entry.label}
							<span class="font-medium text-muted-foreground tabular-nums">{workingCount}</span>
							<span class="sr-only">conversations</span>
							<ChevronRightIcon
								class="ml-auto size-3.5 opacity-60 transition-transform group-hover/working:opacity-100 motion-reduce:transition-none {workingOpen
									? 'rotate-90'
									: ''}"
								aria-hidden="true"
							/>
						</button>
					{:else if entry?.kind === 'header'}
						<p class="px-2 pt-4 pb-1.5 text-xs font-semibold text-foreground/55">{entry.label}</p>
					{:else if entry?.kind === 'project'}
						{@render projectHeader(entry.project, entry.items)}
					{:else if entry?.kind === 'row'}
						<!-- Some air after a project's last task sets the next row apart from it. -->
						<div class={entry.nested === 'last' ? 'pb-1' : ''}>
							{@render row(entry.conversation, entry.project, entry.nested)}
						</div>
					{/if}
				</div>
			{:else}
				<p class="px-2 pt-4 text-sm text-muted-foreground">
					{searchResults
						? `No chats match “${resultsQuery}”.`
						: filter === 'unread'
							? 'Nothing unread.'
							: filter === 'later'
								? 'Nothing snoozed. Snooze a chat from its menu to bring it back later.'
								: settledCount > 0 || shownSnoozed.length > 0
									? 'All caught up.'
									: 'No conversations yet.'}
				</p>
			{/each}
			{#if !searchResults && filter === 'all' && hasMorePages}
				<div {@attach observeSentinel} class="flex justify-center py-2">
					{#if loadingMore}
						<LoaderCircleIcon class="size-4 animate-spin text-muted-foreground" />
					{/if}
				</div>
			{/if}
			{#if !searchResults && filter === 'all' && (settledCount > 0 || (settledItems?.length ?? 0) > 0)}
				{@render shelfHeader(
					'Settled',
					settledCount,
					settledOpen,
					'settled-shelf',
					toggleSettledShelf
				)}
				<!-- Announces what the spinner and error line show. -->
				<p class="sr-only" aria-live="polite">
					{settledAnnouncement}
				</p>
				<div id="settled-shelf">
					{#if settledOpen}
						{#each settledItems ?? [] as c (c.id)}
							<div
								animate:flip={{ duration: flipDuration, easing: cubicOut }}
								transition:fade={{ duration: fadeDuration }}
							>
								{@render settledRow(c)}
							</div>
						{:else}
							{#if settledLoading}
								<div class="flex justify-center py-2">
									<LoaderCircleIcon class="size-4 animate-spin text-muted-foreground" />
								</div>
							{:else if settledItems && !settledError}
								<p class="px-2 py-1 text-xs text-muted-foreground">Nothing settled.</p>
							{/if}
						{/each}
						{#if settledError}
							<p class="flex items-center gap-2 px-2 py-1 text-xs text-muted-foreground">
								<CircleAlertIcon class="size-3.5 shrink-0 text-destructive" aria-hidden="true" />
								<span class="truncate">Couldn't load the settled list.</span>
								<button
									type="button"
									class="shrink-0 rounded font-medium text-foreground underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:px-1 pointer-coarse:py-2"
									onclick={() => loadSettled(settledItems === null || settledItems.length === 0)}
								>
									Retry
								</button>
							</p>
						{:else if settledHasMore}
							{@const remaining = settledCount - (settledItems?.length ?? 0)}
							<!-- Lines up with the row titles above it. -->
							<button
								type="button"
								class="flex w-full items-center gap-2 rounded-md px-2 py-1 text-xs text-muted-foreground outline-none hover:bg-accent/50 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 pointer-coarse:py-2.5"
								disabled={settledLoading}
								onclick={() => loadSettled(false)}
							>
								<span class="flex size-3.5 shrink-0 items-center justify-center" aria-hidden="true">
									{#if settledLoading}
										<LoaderCircleIcon class="size-3.5 animate-spin" />
									{:else}
										<EllipsisIcon class="size-3.5 opacity-60" />
									{/if}
								</span>
								{remaining > 0 ? `Show ${remaining} more` : 'Show more'}
							</button>
						{/if}
					{/if}
				</div>
			{/if}
		</nav>

		<!-- Phones: a compact 4-up row, so the drawer's room goes to conversations. Desktop has
	     the rail instead. -->
		<div
			class="px-2 pt-2 pb-2 max-md:grid max-md:grid-cols-[repeat(4,minmax(0,1fr))_auto] max-md:gap-1 max-md:border-t max-md:px-3 max-md:pb-[calc(0.5rem+env(safe-area-inset-bottom))] md:hidden"
		>
			<p class="px-2 pt-1 pb-1 text-xs font-medium text-muted-foreground max-md:hidden">
				Workspace
			</p>
			<a
				href={resolve('/agents')}
				class={tileClass('/agents')}
				aria-current={isCurrent('/agents') ? 'page' : undefined}
				onclick={handleNavigate}
			>
				<BotIcon class="size-4" />
				<!-- Desktop: `contents` lets the count keep its right-aligned slot in the row. -->
				<span class="flex items-baseline gap-1 md:contents">
					Agents
					{#if agentStats && agentStats.running > 0}
						{@const runningLabel = `${agentStats.running} ${agentStats.running === 1 ? 'agent' : 'agents'} running`}
						<!-- Only activity earns a badge: a bare total of built-ins read as "you have agents"
						next to an empty Agents page. -->
						<span
							class="ml-auto inline-flex items-center gap-1.5 text-xs text-muted-foreground tabular-nums {tileBadge}"
							title={runningLabel}
						>
							<span class="sr-only">{runningLabel}</span>
							<span
								class="size-1.5 animate-pulse rounded-full bg-info motion-reduce:animate-none"
								aria-hidden="true"
							></span>
							<span aria-hidden="true"
								><AnimatedNumber value={agentStats.running} /><span class="ml-1 max-md:hidden"
									>running</span
								></span
							>
						</span>
					{/if}
				</span>
			</a>
			<a
				href={resolve('/memory')}
				class={tileClass('/memory')}
				aria-current={isCurrent('/memory') ? 'page' : undefined}
				onclick={handleNavigate}
			>
				<BrainIcon class="size-4" />
				<!-- Desktop: `contents` lets the count keep its right-aligned slot in the row. -->
				<span class="flex items-baseline gap-1 md:contents">
					Memory
					<!-- A zero is noise; the Memory page says it's empty. -->
					{#if memoryCount}
						<span
							class="ml-auto text-xs text-muted-foreground tabular-nums {tileBadge}"
							title="{memoryCount} {memoryCount === 1 ? 'memory' : 'memories'}"
							><AnimatedNumber value={memoryCount} /><span class="sr-only">
								{memoryCount === 1 ? 'memory' : 'memories'}</span
							></span
						>
					{/if}
				</span>
			</a>
			<a
				href={resolve('/skills')}
				class={tileClass('/skills')}
				aria-current={isCurrent('/skills') ? 'page' : undefined}
				onclick={handleNavigate}
			>
				<SparklesIcon class="size-4" />
				<!-- Desktop: `contents` lets the count keep its right-aligned slot in the row. -->
				<span class="flex items-baseline gap-1 md:contents">
					Skills
					{#if skillCount !== null}
						<span
							class="ml-auto text-xs text-muted-foreground tabular-nums {tileBadge} {skillCount ===
							0
								? 'max-md:hidden'
								: ''}"
							title="{skillCount} {skillCount === 1 ? 'skill' : 'skills'}"
							><AnimatedNumber value={skillCount} /><span class="sr-only">
								{skillCount === 1 ? 'skill' : 'skills'}</span
							></span
						>
					{/if}
				</span>
			</a>
			<a
				href={resolve('/usage')}
				class={tileClass('/usage')}
				aria-current={isCurrent('/usage') ? 'page' : undefined}
				onclick={handleNavigate}
			>
				<GaugeIcon class="size-4 shrink-0" />
				<!-- Desktop: `contents` lets the count keep its right-aligned slot in the row. -->
				<span class="flex items-baseline gap-1 md:contents">
					Usage
					{#if user.role === 'admin' && requestStats && requestStats.running > 0}
						<span
							class="size-1.5 shrink-0 animate-pulse self-center rounded-full bg-info motion-reduce:animate-none"
							title="{requestStats.running} {requestStats.running === 1
								? 'request'
								: 'requests'} running"
						></span>
					{/if}
					<span class="ml-auto inline-flex items-center {tileBadge}">
						<SidebarPlanLimits limits={planLimits} />
					</span>
				</span>
			</a>
			<!-- Phones: the account row folds into this tile; Sign out lives in Settings → Account. -->
			<a
				href={resolve('/settings/account')}
				class="{tileClass('/settings')} justify-center md:hidden"
				aria-label="Settings and account ({user.name})"
				title="Settings"
				aria-current={isCurrent('/settings') ? 'page' : undefined}
				onclick={handleNavigate}
			>
				<!-- The gear says where it leads; the avatar alone reads as a profile badge. -->
				<span class="relative">
					<UserAvatar
						name={user.name}
						image={user.image}
						class="size-7 text-foreground ring-1 ring-border {isCurrent('/settings')
							? 'bg-background'
							: 'bg-muted'}"
					/>
					<SettingsIcon
						class="absolute -right-1.5 -bottom-1 size-[18px] rounded-full bg-background p-[3px] text-foreground/80 ring-1 ring-border"
						aria-hidden="true"
					/>
				</span>
			</a>
		</div>
	</div>
</aside>

<Dialog.Root open={renameTarget !== null} onOpenChange={(open) => !open && (renameTarget = null)}>
	<Dialog.Content>
		<Dialog.Header>
			<Dialog.Title>Rename conversation</Dialog.Title>
		</Dialog.Header>
		<form onsubmit={submitRename} class="flex flex-col gap-4">
			<Input bind:value={renameText} maxlength={200} placeholder="Conversation title" />
			<Dialog.Footer>
				<Button type="submit">Save</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>

<Dialog.Root open={bulkDeleting} onOpenChange={(open) => (bulkDeleting = open)}>
	<Dialog.Content>
		<Dialog.Header>
			<Dialog.Title>Delete {plural(selected.size)}?</Dialog.Title>
			<Dialog.Description>They will be moved to trash and purged after 30 days.</Dialog.Description>
		</Dialog.Header>
		{@const titles = [...selected.values()].map(displayTitle)}
		<ul class="divide-y rounded-md border text-sm">
			{#each titles.slice(0, 5) as title, i (i)}
				<li class="truncate px-3 py-1.5">{title}</li>
			{/each}
			{#if titles.length > 5}
				<li class="px-3 py-1.5 text-muted-foreground">and {titles.length - 5} more</li>
			{/if}
		</ul>
		<Dialog.Footer>
			<Button variant="outline" onclick={() => (bulkDeleting = false)}>Cancel</Button>
			<Button variant="destructive" onclick={bulkDelete}>Delete {selected.size}</Button>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>

<Lazy when={makePrivateTargets !== null} load={() => import('./MakePrivateDialog.svelte')}>
	{#snippet children(MakePrivateDialog)}
		<MakePrivateDialog
			targets={makePrivateTargets}
			admin={user.role === 'admin'}
			onclose={() => (makePrivateTargets = null)}
			ondone={madePrivate}
		/>
	{/snippet}
</Lazy>

<Lazy when={snoozeTarget !== null} load={() => import('./SnoozeDialog.svelte')}>
	{#snippet children(SnoozeDialog)}
		<SnoozeDialog
			conversation={snoozeTarget}
			onclose={() => (snoozeTarget = null)}
			onchanged={() => invalidateAll()}
		/>
	{/snippet}
</Lazy>

<Dialog.Root open={deleteTarget !== null} onOpenChange={(open) => !open && (deleteTarget = null)}>
	<Dialog.Content>
		<Dialog.Header>
			<Dialog.Title>Delete conversation?</Dialog.Title>
			<Dialog.Description>
				"{deleteTarget ? displayTitle(deleteTarget) : ''}" will be moved to trash and purged after
				30 days.
			</Dialog.Description>
		</Dialog.Header>
		<Dialog.Footer>
			<Button variant="outline" onclick={() => (deleteTarget = null)}>Cancel</Button>
			<Button variant="destructive" onclick={confirmDelete}>Delete</Button>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>

<style>
	.brand-cursor {
		animation: brand-blink 1.06s steps(1) infinite;
	}
	@keyframes brand-blink {
		0%,
		53% {
			opacity: 1;
		}
		54%,
		100% {
			opacity: 0;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.brand-cursor {
			animation: none;
		}
	}
</style>
