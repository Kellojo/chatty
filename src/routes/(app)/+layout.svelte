<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';
	import { afterNavigate, goto, preloadCode, preloadData } from '$app/navigation';
	import { navigating, page } from '$app/state';
	import { launch } from '$lib/launch-transition.js';
	import { resolve } from '$app/paths';
	import { toast } from 'svelte-sonner';
	import {
		DefaultCodingModel,
		setDefaultCodingModel
	} from '$lib/state/default-coding-model.svelte.js';
	import { FavoriteModels, setFavoriteModels } from '$lib/state/favorite-models.svelte.js';
	import {
		TrustedImageHosts,
		setTrustedImageHosts
	} from '$lib/state/trusted-image-hosts.svelte.js';
	import { MediaQuery } from 'svelte/reactivity';
	import Sidebar from '$lib/components/app/Sidebar.svelte';
	import AttentionNotifier from '$lib/components/app/AttentionNotifier.svelte';
	import OfflineBanner from '$lib/components/app/OfflineBanner.svelte';
	import Lazy from '$lib/components/app/Lazy.svelte';
	import { registerCommands } from '$lib/state/commands.js';
	import BoxesIcon from '@lucide/svelte/icons/boxes';
	import CopyIcon from '@lucide/svelte/icons/copy';
	import KeyboardIcon from '@lucide/svelte/icons/keyboard';
	import SquarePenIcon from '@lucide/svelte/icons/square-pen';
	import PanelLeftIcon from '@lucide/svelte/icons/panel-left';
	import { Button } from '$lib/components/ui/button/index.js';
	import { cn } from '$lib/utils.js';
	import { whenIdle } from '$lib/hydration.js';
	import { loadMarkdownEngine } from '$lib/components/ai/markdown/index.js';
	import { startServerEvents } from '$lib/state/events.svelte.js';
	import { startMessageQueueSync } from '$lib/state/message-queue.svelte.js';
	import { claimUserDataCaches } from '$lib/offline-cache.js';
	import { isChatContext, setSidebarState } from '$lib/components/app/sidebar-state.svelte.js';
	import { drawerSwipe, SETTLE_EASING } from '$lib/components/app/drawer-swipe.js';
	import { haptic, preloadHaptics } from '$lib/haptics.svelte.js';
	import {
		chatShortcuts,
		isTypingTarget,
		matchShortcut,
		modelPicker,
		shortcutLabel
	} from '$lib/state/shortcuts.js';
	import type { LayoutData } from './$types';

	let { data, children }: { data: LayoutData; children: import('svelte').Snippet } = $props();

	/** The sidebar's pages and the ones they lead to: their code loads ahead of time. */
	const NEXT_PAGES = [
		'/(app)/agents',
		'/(app)/agents/[id]',
		'/(app)/agents/new',
		'/(app)/skills',
		'/(app)/skills/[name]',
		'/(app)/skills/new',
		'/(app)/memory',
		'/(app)/usage',
		'/(app)/settings/account'
	] as const;

	const isDesktop = new MediaQuery('(min-width: 768px)');

	setFavoriteModels(new FavoriteModels(untrack(() => data.settings.favoriteModels)));
	setDefaultCodingModel(new DefaultCodingModel(untrack(() => data.settings.codingDefaultModel)));
	setTrustedImageHosts(new TrustedImageHosts(untrack(() => data.settings.trustedImageHosts)));

	let sidebarOpen = $state(data.sidebarOpen);
	let mobileOpen = $state(false);

	const chatContext = $derived(isChatContext(page.url.pathname));
	// Widths match Sidebar.svelte: the rail is w-18 (72px), rail and panel w-104 (416px).
	// Desktop: the rail always shows; the Inbox panel beside it only on chat pages, and
	// only while it's open (sidebarOpen, remembered). Every other page takes that room.
	const panelShown = $derived(sidebarOpen && chatContext);
	const desktopSidebarWidth = $derived(panelShown ? '416px' : '72px');

	// The rail's Inbox brings back the chat you left for Settings, Agents and the like.
	let lastChatPath = '/';
	afterNavigate(({ to }) => {
		if (to && isChatContext(to.url.pathname)) lastChatPath = to.url.pathname;
	});

	setSidebarState({
		get mobileOpen() {
			return mobileOpen;
		},
		showOnPhone() {
			if (!isDesktop.current) mobileOpen = true;
		}
	});

	function setSidebarOpen(open: boolean) {
		sidebarOpen = open;
		void fetch('/api/user/settings', {
			method: 'PUT',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ sidebarOpen: open })
		});
	}

	// The open and close buttons swap places, so focus follows: opening moves it to the
	// sidebar's close button, closing with that button moves it back to the floating one.
	// (Closing because a link was followed leaves focus where navigation puts it.)
	let sidebarCloseButton = $state<HTMLElement | null>(null);

	/** Desktop: shows the Inbox panel, going back to the last chat from other pages. */
	async function openInbox() {
		if (!sidebarOpen) setSidebarOpen(true);
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- a pathname the router already visited
		if (!chatContext) await goto(lastChatPath);
	}

	/** What gets focus once the sidebar closes: the button that opens it again. */
	function sidebarOpener() {
		return isDesktop.current
			? document.querySelector<HTMLElement>('[data-rail-inbox]')
			: sidebarButton;
	}

	/** `moveFocus` is off for the keyboard shortcut, which leaves focus where you were typing. */
	async function toggleSidebar(moveFocus = true) {
		// Closing with focus inside (e.g. the search box) mustn't leave it in a hidden field.
		const focusInside = !!document.activeElement?.closest('aside [data-inbox-panel]');
		if (isDesktop.current) {
			if (panelShown) setSidebarOpen(false);
			else await openInbox();
		} else {
			mobileOpen = !mobileOpen;
		}
		await tick();
		const open = isDesktop.current ? panelShown : mobileOpen;
		// The phone drawer covers the page, so focus goes into it even from the shortcut.
		if (open && (moveFocus || !isDesktop.current))
			sidebarCloseButton?.focus({ preventScroll: true });
		if (!open && focusInside && !focusComposer()) sidebarOpener()?.focus({ preventScroll: true });
	}

	let sidebarSearch = $state<HTMLInputElement | null>(null);

	async function closeSidebar() {
		const fromCloseButton = !!sidebarCloseButton && document.activeElement === sidebarCloseButton;
		if (isDesktop.current) setSidebarOpen(false);
		else mobileOpen = false;
		if (!fromCloseButton) return;
		await tick();
		sidebarOpener()?.focus({ preventScroll: true });
	}

	// The floating sidebar button is a plain ghost button until a page scrolls beneath
	// it; then it gets a backing so it doesn't read as part of the content (overContent).
	// Phones also hide it while scrolling down and bring it back on scroll up. Scrollers
	// that start below it (the chat timeline, under its topbar) never pass under it, so
	// they leave it alone.
	let buttonHidden = $state(false);
	let overContent = $state(false);
	let sidebarButton = $state<HTMLElement | null>(null);
	const lastScrollTop = new WeakMap<Element, number>();
	// Scrollers inside another scroller (a streaming command's output, a code block)
	// can sit under the button once the outer one scrolls them up, but they never move
	// the page, so only outermost scrollers count. Cached: scroll events fire a lot.
	const nestedScroller = new WeakMap<Element, boolean>();
	function isNestedScroller(el: Element): boolean {
		let nested = nestedScroller.get(el);
		if (nested === undefined) {
			nested = false;
			for (let node = el.parentElement; node && node !== document.body; node = node.parentElement) {
				if (/(auto|scroll)/.test(getComputedStyle(node).overflowY)) {
					nested = true;
					break;
				}
			}
			nestedScroller.set(el, nested);
		}
		return nested;
	}
	function onAnyScroll(event: Event) {
		const el = event.target;
		if (!(el instanceof Element) || isNestedScroller(el)) return;
		const top = el.scrollTop;
		const last = lastScrollTop.get(el) ?? 0;
		lastScrollTop.set(el, top);
		// offsetTop ignores the slide-away transform, so this is where the button rests.
		const buttonBottom = sidebarButton ? sidebarButton.offsetTop + sidebarButton.offsetHeight : 48;
		if (el.getBoundingClientRect().top >= buttonBottom - 4) return;
		overContent = top > 4;
		if (isDesktop.current) return;
		if (top < 48 || top < last - 8) buttonHidden = false;
		else if (top > last + 8) buttonHidden = true;
	}
	afterNavigate(() => {
		buttonHidden = false;
		overContent = false;
	});

	// SvelteKit keeps the old page up until the next one has loaded, while the
	// sidebar (and the phone drawer closing) already moved on; so the old page
	// dims meanwhile. Followed through `complete` rather than `navigating.to`
	// alone, which a cancelled navigation leaves set. Not for the new-chat launch,
	// whose "before" snapshot is the start screen as it was.
	let navigationPending = $state(false);
	$effect(() => {
		const { to, complete } = navigating;
		const samePage = to?.url.pathname === untrack(() => page.url.pathname);
		if (!to || !complete || samePage || launch.armed) {
			navigationPending = false;
			return;
		}
		navigationPending = true;
		let current = true;
		complete
			.catch(() => undefined)
			.finally(() => {
				if (current) navigationPending = false;
			});
		return () => {
			current = false;
		};
	});

	// ── keyboard shortcuts and the command palette ───────────────────────────
	const OVERLAY = '[role=dialog], [role=alertdialog], [role=menu], [role=listbox], dialog';

	/** Focus is in, or a modal is showing, something that owns its own keys. */
	function inOverlay(target: EventTarget | null): boolean {
		if (target instanceof Element && target.closest(OVERLAY)) return true;
		return document.querySelector('[role=dialog][data-state=open], [role=alertdialog]') !== null;
	}

	function focusComposer(): boolean {
		const textarea = document.querySelector<HTMLTextAreaElement>('main textarea[data-composer]');
		if (!textarea || textarea.disabled) return false;
		textarea.focus();
		const end = textarea.value.length;
		textarea.setSelectionRange(end, end);
		return true;
	}

	/**
	 * Scrolls a sidebar row into view within its list only. `scrollIntoView` would also
	 * scroll sideways, sliding the closed phone drawer onto the screen.
	 */
	function scrollIntoList(row: HTMLElement) {
		const list = row.closest('nav');
		if (!list) return;
		const rowBox = row.getBoundingClientRect();
		const listBox = list.getBoundingClientRect();
		if (rowBox.top < listBox.top) list.scrollTop -= listBox.top - rowBox.top;
		else if (rowBox.bottom > listBox.bottom) list.scrollTop += rowBox.bottom - listBox.bottom;
	}

	/** The sidebar's conversation links, top to bottom, and the open one's index (or -1). */
	function conversationLinks() {
		const links = [...document.querySelectorAll<HTMLAnchorElement>('a[data-conversation-id]')];
		const current = links.findIndex((a) => a.dataset.conversationId === page.params.id);
		return { links, current };
	}

	/** Moves to the conversation above or below the open one, in sidebar order. */
	function stepConversation(step: 1 | -1): boolean {
		const { links, current } = conversationLinks();
		if (links.length === 0) return false;
		// From a page that isn't a listed chat, both directions start at the top (the newest).
		const next = current === -1 ? 0 : current + step;
		const target = links[next];
		const id = target?.dataset.conversationId;
		if (!id) return false;
		scrollIntoList(target);
		void goto(resolve(`chat/${id}`)).then(() => {
			if (page.params.id === id) preloadNextStep(step);
		});
		return true;
	}

	// Stepping through chats tends to go on in the same direction, so once a step
	// has landed, the next chat that way is preloaded while the browser is idle
	// (SvelteKit keeps one preload, so only that one; hovering a link replaces it).
	let preloadHandle: number | undefined;
	function preloadNextStep(step: 1 | -1) {
		const idle = window.requestIdleCallback ?? ((fn: () => void) => window.setTimeout(fn, 200));
		const cancel = window.cancelIdleCallback ?? window.clearTimeout;
		if (preloadHandle !== undefined) cancel(preloadHandle);
		preloadHandle = idle(() => {
			preloadHandle = undefined;
			const { links, current } = conversationLinks();
			const id = current === -1 ? undefined : links[current + step]?.dataset.conversationId;
			if (id) void preloadData(resolve(`chat/${id}`)).catch(() => undefined);
		});
	}

	let shortcutsOpen = $state(false);
	let paletteOpen = $state(false);

	function newChat() {
		void goto(resolve('')).then(focusComposer);
	}

	function openChat(id: string) {
		void goto(resolve(`chat/${id}`)).then(focusComposer);
	}

	// The shell's own actions in the command palette.
	onMount(() =>
		registerCommands(() => {
			const lastReply = chatShortcuts()?.lastReply();
			const picker = modelPicker();
			return [
				{
					id: 'new-chat',
					label: 'New chat',
					group: 'Actions',
					icon: SquarePenIcon,
					keywords: ['start', 'conversation'],
					shortcut: 'new-chat',
					run: newChat
				},
				...(picker
					? [
							{
								id: 'model-picker',
								label: 'Choose a model',
								group: 'Actions' as const,
								icon: BoxesIcon,
								keywords: ['switch model', 'provider'],
								shortcut: 'model-picker' as const,
								run: () => void picker()
							}
						]
					: []),
				...(lastReply
					? [
							{
								id: 'copy-last-reply',
								label: 'Copy the last reply',
								group: 'Actions' as const,
								icon: CopyIcon,
								keywords: ['clipboard', 'answer'],
								run: () => copyLastReply(lastReply)
							}
						]
					: []),
				{
					id: 'toggle-sidebar',
					label: isDesktop.current
						? panelShown
							? 'Hide inbox'
							: 'Show inbox'
						: mobileOpen
							? 'Hide sidebar'
							: 'Show sidebar',
					group: 'Actions',
					icon: PanelLeftIcon,
					keywords: ['toggle sidebar'],
					shortcut: 'toggle-sidebar',
					run: () => toggleSidebar(false)
				},
				{
					id: 'show-shortcuts',
					label: 'Keyboard shortcuts',
					group: 'Actions',
					icon: KeyboardIcon,
					keywords: ['keys', 'hotkeys', 'help'],
					shortcut: 'show-shortcuts',
					run: () => (shortcutsOpen = true)
				}
			];
		})
	);

	// ── phone drawer swipe: right on a chat to open, left on the drawer to close ──
	let drawerTrack = $state<HTMLElement | null>(null);
	/** How far open the drawer is while a finger drags it (0..1), else null. */
	let dragProgress = $state<number | null>(null);
	/** Duration of the settle animation after a swipe, so it keeps the finger's speed. */
	let settleMs = $state<number | null>(null);
	let settleTimer: ReturnType<typeof setTimeout> | undefined;

	function isChatPage() {
		const path = page.url.pathname;
		return path === '/' || path.startsWith('/chat/');
	}

	function startDrawerSwipe(track: HTMLElement) {
		return drawerSwipe(track, {
			isOpen: () => mobileOpen,
			width: () => window.innerWidth,
			canStart(target, open) {
				if (isDesktop.current || inOverlay(target)) return false;
				if (target.closest('[data-no-swipe]')) return false;
				return open ? !!target.closest('aside') : !!target.closest('main') && isChatPage();
			},
			ondrag(offset) {
				clearTimeout(settleTimer);
				settleMs = null;
				dragProgress = offset / window.innerWidth;
			},
			onrelease({ open, durationMs }) {
				dragProgress = null;
				settleMs = durationMs;
				clearTimeout(settleTimer);
				settleTimer = setTimeout(() => (settleMs = null), durationMs + 50);
				const focused = document.activeElement;
				if (!open && focused instanceof HTMLElement && focused.closest('aside')) focused.blur();
				if (open !== mobileOpen) haptic('light');
				mobileOpen = open;
			}
		});
	}

	async function copyLastReply(text: string) {
		try {
			await navigator.clipboard.writeText(text);
			toast.success('Copied the last reply');
		} catch {
			toast.error('Failed to copy');
		}
	}

	function onKeydown(event: KeyboardEvent) {
		if (event.defaultPrevented) return;
		const action = matchShortcut(event, isTypingTarget(event.target));
		if (!action) return;
		switch (action) {
			case 'escape':
				// The sidebar's own fields (search) handle Esc; it shouldn't stop a reply.
				if (inOverlay(event.target)) return;
				if (event.target instanceof Element && event.target.closest('aside')) {
					// Esc in an empty search box goes back to where you were.
					if (event.target === sidebarSearch && !sidebarSearch.value) {
						event.preventDefault();
						if (!isDesktop.current) mobileOpen = false;
						if (!focusComposer()) sidebarSearch.blur();
					}
					return;
				}
				if (chatShortcuts()?.escape()) event.preventDefault();
				return;
			case 'focus-composer':
				if (inOverlay(event.target)) return;
				if (focusComposer()) event.preventDefault();
				return;
			case 'new-chat':
				if (inOverlay(event.target)) return;
				event.preventDefault();
				newChat();
				return;
			case 'command-palette':
				// Toggles, like the shortcuts list; never on top of another modal.
				if (!paletteOpen && inOverlay(event.target)) return;
				event.preventDefault();
				paletteOpen = !paletteOpen;
				return;
			case 'show-shortcuts':
				// Toggles: the same keys close it again, but don't stack it on another modal.
				if (!shortcutsOpen && inOverlay(event.target)) return;
				event.preventDefault();
				shortcutsOpen = !shortcutsOpen;
				return;
			case 'toggle-sidebar':
				if (inOverlay(event.target)) return;
				event.preventDefault();
				void toggleSidebar(false);
				return;
			case 'previous-chat':
			case 'next-chat':
				if (inOverlay(event.target)) return;
				if (stepConversation(action === 'next-chat' ? 1 : -1)) event.preventDefault();
				return;
			case 'model-picker':
				if (inOverlay(event.target)) return;
				if (modelPicker()?.()) event.preventDefault();
				return;
		}
	}

	onMount(() => {
		// Drops offline chat caches another account on this device left behind.
		void claimUserDataCaches(data.user.id);
		preloadHaptics();
		// So the first chat opened from here shows at once.
		whenIdle(() => void loadMarkdownEngine().catch(() => undefined));
		whenIdle(() => {
			for (const id of NEXT_PAGES) void preloadCode(id).catch(() => undefined);
		});
		document.addEventListener('scroll', onAnyScroll, { capture: true, passive: true });
		const stopEvents = startServerEvents();
		const stopQueueSync = startMessageQueueSync();
		const stopDrawerSwipe = drawerTrack ? startDrawerSwipe(drawerTrack) : undefined;
		return () => {
			stopDrawerSwipe?.();
			clearTimeout(settleTimer);
			stopQueueSync();
			stopEvents();
			document.removeEventListener('scroll', onAnyScroll, { capture: true });
		};
	});
</script>

<svelte:window onkeydown={onKeydown} />

<OfflineBanner />

<Lazy when={shortcutsOpen} load={() => import('$lib/components/app/ShortcutsDialog.svelte')}>
	{#snippet children(ShortcutsDialog)}
		<ShortcutsDialog bind:open={shortcutsOpen} />
	{/snippet}
</Lazy>

<Lazy when={paletteOpen} load={() => import('$lib/components/app/CommandPalette.svelte')}>
	{#snippet children(CommandPalette)}
		<CommandPalette
			bind:open={paletteOpen}
			isAdmin={data.user.role === 'admin'}
			onopenchat={openChat}
		/>
	{/snippet}
</Lazy>

<AttentionNotifier
	conversations={data.conversations}
	unreadIds={data.unreadIds}
	triggers={data.settings.notificationTriggers}
/>

<!--
	One persistent structure for both breakpoints, switched with CSS (md:) so the
	page (and e.g. a chat draft) survives crossing 768px and SSR matches either.
	Mobile: a 200%-wide sliding container with sidebar and content side by side.
	Desktop: the wrappers dissolve (display: contents) into an in-flow,
	collapsible sidebar next to a flexible main.
-->
<!-- Starts below the title bar strip of the installed desktop app (--titlebar-height,
     zero elsewhere); the strip above the sidebar takes the sidebar's colour. -->
<div
	class="fixed top-0 left-0 h-(--titlebar-height) w-(--sidebar-width) border-r bg-muted/30 transition-[width] duration-200 max-md:hidden"
	style:--sidebar-width={desktopSidebarWidth}
	aria-hidden="true"
></div>
<!-- --sidebar-inset lets columns centre on the viewport (center-in-viewport utility). -->
<div
	class={cn(
		// While the on-screen keyboard is up, only the area above it (visual-viewport.ts).
		'flex h-screen overflow-hidden pt-(--titlebar-height) transition-[--sidebar-inset] duration-200 in-data-keyboard:h-(--app-height)',
		panelShown ? 'md:[--sidebar-inset:416px]' : 'md:[--sidebar-inset:72px]'
	)}
>
	<!-- While a finger drags it, it follows without a transition; letting go settles it
	     open or closed at the finger's speed (settleMs), as iOS does. -->
	<div
		bind:this={drawerTrack}
		data-drawer-track
		class={cn(
			'fixed top-(--titlebar-height) bottom-0 left-0 flex w-[200%] md:contents',
			// iOS keeps the layout viewport (and bottom: 0) behind the keyboard: follow the visible area.
			'in-data-keyboard:top-[calc(var(--titlebar-height)+var(--app-offset))] in-data-keyboard:bottom-auto in-data-keyboard:h-[calc(var(--app-height)-var(--titlebar-height))]',
			dragProgress === null && 'transition-transform duration-300 ease-out'
		)}
		style:transform={dragProgress !== null
			? `translate3d(calc(${dragProgress * 50}% - 50%), 0, 0)`
			: mobileOpen
				? 'translateX(0)'
				: 'translateX(-50%)'}
		style:transition-duration={settleMs !== null ? `${settleMs}ms` : undefined}
		style:transition-timing-function={settleMs !== null ? SETTLE_EASING : undefined}
	>
		<div
			class="h-full w-1/2 shrink-0 md:w-(--sidebar-width) md:overflow-hidden md:transition-[width] md:duration-200 max-md:[&>aside]:w-full"
			style:--sidebar-width={desktopSidebarWidth}
		>
			<Sidebar
				user={data.user}
				conversations={data.conversations}
				hasMore={data.hasMoreConversations}
				unreadIds={data.unreadIds}
				failedUnreadIds={data.failedUnreadIds}
				snoozed={data.snoozed}
				settledCount={data.settledCount}
				autoSettleDays={data.autoSettleDays}
				bind:closeButton={sidebarCloseButton}
				bind:searchInput={sidebarSearch}
				panel={panelShown}
				oninbox={() => void openInbox()}
				onclose={closeSidebar}
				onshowshortcuts={() => (shortcutsOpen = true)}
				onopenresult={() => void tick().then(focusComposer)}
			/>
		</div>
		<div class="h-full w-1/2 shrink-0 md:contents">
			<!-- Every page starts below a phone's status bar / notch (zero elsewhere). -->
			<!-- Dims only after a moment, so quick navigations don't flicker; the new page shows at once. -->
			<main
				class={cn(
					'relative flex h-full min-w-0 flex-col pt-(--safe-top) transition-opacity duration-0 md:flex-1',
					navigationPending && 'opacity-50 delay-150 duration-200'
				)}
				aria-busy={navigationPending || undefined}
			>
				{@render children()}
			</main>
		</div>
	</div>

	<!-- Phones only (desktop has the rail's Inbox). The same ghost icon button as the
	     sidebar's close button. -->
	<Button
		variant="ghost"
		size="icon-sm"
		class={cn(
			// Sits centred in the first row of every page, the 48px chat header. Page titles
			// (PageHeader) line up with it.
			'fixed top-[calc(0.25rem+var(--app-top))] left-[calc(0.375rem+env(safe-area-inset-left))] z-20 size-10 duration-200 md:hidden',
			overContent &&
				'bg-background shadow-sm ring-1 ring-border hover:bg-muted dark:bg-popover dark:shadow-black/40 dark:ring-foreground/15 dark:hover:bg-accent',
			buttonHidden && 'max-md:pointer-events-none max-md:-translate-y-16 max-md:opacity-0',
			mobileOpen && dragProgress === null && 'max-md:hidden'
		)}
		style={dragProgress !== null && !isDesktop.current
			? `opacity: ${1 - Math.min(1, dragProgress * 2)}`
			: undefined}
		bind:ref={sidebarButton}
		data-sidebar-toggle
		tabindex={buttonHidden && !isDesktop.current ? -1 : undefined}
		aria-hidden={buttonHidden && !isDesktop.current ? 'true' : undefined}
		onclick={() => toggleSidebar()}
		aria-label="Open sidebar"
		title="Open sidebar ({shortcutLabel('toggle-sidebar')})"
	>
		<PanelLeftIcon class="size-[18px]" strokeWidth={1.75} />
	</Button>
</div>
