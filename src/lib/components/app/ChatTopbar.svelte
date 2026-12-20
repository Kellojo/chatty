<script lang="ts">
	import { toast } from 'svelte-sonner';
	import ModelPicker from './ModelPicker.svelte';
	import CodingTaskBar from './CodingTaskBar.svelte';
	import ConversationMenu, { type ContextUsage } from './ConversationMenu.svelte';
	import HandoffDialog from './HandoffDialog.svelte';
	import CodingBrowserPreview from './CodingBrowserPreview.svelte';
	import PrivateChatBadge from './PrivateChatBadge.svelte';
	import SquareTerminalIcon from '@lucide/svelte/icons/square-terminal';
	import AppWindowIcon from '@lucide/svelte/icons/app-window';
	import MessageSquareIcon from '@lucide/svelte/icons/message-square';
	import LayoutDashboardIcon from '@lucide/svelte/icons/layout-dashboard';
	import PanelRightIcon from '@lucide/svelte/icons/panel-right';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { MediaQuery } from 'svelte/reactivity';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Badge } from '$lib/components/ui/badge/index.js';
	import { getSidebarState } from './sidebar-state.svelte.js';
	import { decodeModelRef, encodeModelRef } from '$lib/model-ref.js';
	import type {
		Agent,
		Conversation,
		ModelMapping,
		PickerModelGroup,
		PrivateDataStatus
	} from '$lib/types.js';
	import { PRIVATE_DATA_OFF } from '$lib/private-data.js';
	import type { CodingConversation, CodingEnvironment } from '$lib/coding-environments.js';
	import type { CodingBrowserActivity } from '$lib/coding-preview.js';
	import { canCreatePullRequest } from '$lib/coding-task-details.js';

	let {
		conversation,
		groups,
		mappings = [],
		defaultModel,
		personas,
		coding = null,
		codingEnvironmentName = null,
		codingBrowserActivity = null,
		chatBrowserUsed = false,
		chatBrowserActivity = null,
		oncreatepr,
		codingEnvironments = [],
		codingAgents = [],
		handoffDisabled = false,
		messageCount,
		privateData = PRIVATE_DATA_OFF,
		contextUsage = null,
		view = 'chat',
		drawerOpen = false,
		ontoggledrawer,
		onupdated
	}: {
		conversation: Conversation;
		groups: PickerModelGroup[];
		mappings?: ModelMapping[];
		defaultModel?: { providerId: string; modelId: string } | null;
		personas?: Agent[];
		/** Set for coding tasks: the remote agent's model is fixed, so show the task instead. */
		coding?: CodingConversation | null;
		codingEnvironmentName?: string | null;
		/** The coding agent's browser use in its current run. */
		codingBrowserActivity?: CodingBrowserActivity | null;
		/** A plain chat whose assistant used its own browser: offers the live preview. */
		chatBrowserUsed?: boolean;
		/** The assistant's browser use in the reply being written; opens the picture-in-picture. */
		chatBrowserActivity?: CodingBrowserActivity | null;
		oncreatepr?: () => void;
		/** Where a chat can be handed off to (empty inside coding tasks). */
		codingEnvironments?: CodingEnvironment[];
		codingAgents?: Agent[];
		/** No messages yet, or a reply is still coming. */
		handoffDisabled?: boolean;
		/** Messages in the chat, so the handoff dialog keeps its draft while it's unchanged. */
		messageCount?: number;
		/** The app shell's private-data switches (lock, privacy menu items). */
		privateData?: PrivateDataStatus;
		/** How full the model's context is after the latest reply; shown in the ⋯ menu. */
		contextUsage?: ContextUsage | null;
		/** Chat or canvas view of this conversation; the toggle switches it through `?view=`. */
		view?: 'chat' | 'canvas';
		/** Canvas view: whether the chat drawer is open. */
		drawerOpen?: boolean;
		/** Canvas view: opens or closes the chat drawer. */
		ontoggledrawer?: () => void;
		onupdated: (c: Conversation) => void;
	} = $props();

	let handoffOpen = $state(false);
	// Coding-task dialogs, opened from the task bar or (on phones) from the ⋯ menu.
	let codingSettingsOpen = $state(false);
	let codingPreviewOpen = $state(false);
	/** A plain chat's browser preview, from the header button or (on phones) the ⋯ menu. */
	let chatPreviewOpen = $state(false);
	const hasChatBrowser = $derived(!coding && (chatBrowserUsed || !!chatBrowserActivity));
	const isPrivate = $derived(privateData.enabled && conversation.private);
	const canHandoff = $derived(
		!coding && (codingEnvironments.length > 0 || codingAgents.length > 0)
	);

	let saving = $state(false);

	const sidebar = getSidebarState();
	// Phones put the picker under the title (left), wider screens on the right.
	const isPhone = new MediaQuery('(max-width: 639px)');
	// Room for the floating sidebar button, only as much as it overlaps the centred
	// column: 2.5rem on phones, 3rem on desktop (+ the column's 1rem padding) when the
	// column touches the left edge, shrinking to nothing once the margin beside the
	// column clears the button (and a gap after it).
	// Breakpoint classes rather than a JS media query, which renders as mobile on the
	// server and jumps on desktop. On desktop the button only shows with the sidebar closed.
	const sidebarOffset = $derived(
		sidebar === undefined
			? ''
			: sidebar.open
				? 'max-md:pl-[min(2.5rem,max(0px,calc(3.5rem_-_(100%_-_48rem)/2)))]'
				: 'pl-[min(2.5rem,max(0px,calc(3.5rem_-_(100%_-_48rem)/2)))] md:pl-[min(3rem,max(0px,calc(4.5rem_-_(100%_-_48rem)/2)))]'
	);

	const defaultModelValue = $derived(defaultModel ? encodeModelRef(defaultModel) : '');
	const currentModelValue = $derived(
		conversation.providerId && conversation.modelId
			? encodeModelRef({ providerId: conversation.providerId, modelId: conversation.modelId })
			: defaultModelValue
	);

	async function patch(body: Record<string, unknown>) {
		saving = true;
		try {
			const res = await fetch(`/api/conversations/${conversation.id}`, {
				method: 'PATCH',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify(body)
			});
			if (!res.ok) {
				const data = await res.json().catch(() => null);
				throw new Error(data?.message ?? 'Failed to update conversation');
			}
			const { conversation: updated } = (await res.json()) as { conversation: Conversation };
			onupdated(updated);
		} catch (e) {
			toast.error(e instanceof Error ? e.message : 'Failed to update conversation');
		} finally {
			saving = false;
		}
	}

	function selectModel(value: string) {
		const { providerId, modelId } = decodeModelRef(value);
		patch({ providerId, modelId });
	}

	const displayTitle = $derived(conversation.title || (coding ? 'New task' : 'New chat'));

	// The Chat | Canvas toggle only shows in a chat that uses a canvas: one it has (made by the user
	// or the model), or the one open now. Any other chat opens one from the ⋯ menu or the palette.
	let openedCanvas = $state(false);
	$effect.pre(() => {
		if (view === 'canvas') openedCanvas = true;
	});
	const showViewToggle = $derived(conversation.hasBoard || view === 'canvas' || openedCanvas);

	function setView(next: 'chat' | 'canvas') {
		if (next === view) return;
		const url = new URL(page.url);
		url.searchParams.set('view', next);
		// The page reads the view from the URL, so reload and back/forward keep it.
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- this page's own URL
		void goto(url, { replaceState: true, noScroll: true, keepFocus: true });
	}

	/** Arrow keys move between the views, like any radio group; the new one takes focus. */
	function onViewKeydown(e: KeyboardEvent) {
		const step = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key];
		if (!step) return;
		e.preventDefault();
		const i = VIEWS.findIndex((v) => v.value === view);
		const next = VIEWS[(i + step + VIEWS.length) % VIEWS.length];
		setView(next.value);
		const group = e.currentTarget as HTMLElement;
		requestAnimationFrame(() => group.querySelector<HTMLElement>('[aria-checked="true"]')?.focus());
	}

	const VIEWS = [
		{ value: 'chat', label: 'Chat', icon: MessageSquareIcon },
		{ value: 'canvas', label: 'Canvas', icon: LayoutDashboardIcon }
	] as const;

	const personaLabel = $derived(
		conversation.agentId
			? (personas?.find((p) => p.id === conversation.agentId)?.name ?? null)
			: null
	);
</script>

<!-- Same centred column as the messages, so the header reads as part of the chat. -->
<!-- On the canvas it floats over the board, see-through. -->
<header
	class="shrink-0 {sidebarOffset} {view === 'canvas'
		? 'relative z-20 bg-background/60 backdrop-blur-md'
		: ''}"
>
	<div
		class="mx-auto flex h-12 w-full max-w-3xl center-in-viewport items-center gap-1 px-4 md:h-14"
	>
		{#if coding}
			<CodingTaskBar
				{coding}
				title={displayTitle}
				environmentName={codingEnvironmentName}
				{oncreatepr}
				bind:settingsOpen={codingSettingsOpen}
				bind:previewOpen={codingPreviewOpen}
				browserActivity={codingBrowserActivity}
			/>
		{:else}
			<!-- Main info first: what this chat is, then the controls. On phones the model
			     sits under the title as a subtitle, so the title gets the row's full width;
			     from sm up the wrapper dissolves and the picker joins the controls on the right. -->
			<div
				class="flex min-w-0 flex-1 flex-col justify-center max-sm:relative max-sm:self-stretch max-sm:transition-opacity max-sm:active:opacity-60 sm:contents max-sm:pointer-fine:hover:opacity-80"
			>
				<div class="flex min-w-0 items-center gap-1.5">
					<h1
						class="min-w-0 truncate text-[15px] leading-5 font-semibold sm:font-medium md:text-base"
						title={displayTitle}
					>
						{displayTitle}
					</h1>
					{#if isPrivate}
						<PrivateChatBadge
							reason={conversation.privateReason}
							class="max-sm:relative max-sm:z-10"
						/>
					{/if}
					{#if personaLabel}
						<Badge variant="secondary" class="shrink-0 max-sm:hidden" title="Persona">
							{personaLabel}
						</Badge>
					{/if}
				</div>
				<!-- The subtitle row on phones; dissolves from sm up like its parent. Phones have
				     no room for the persona badge, so the persona leads the subtitle instead. -->
				<div class="flex min-w-0 items-center max-sm:mt-px sm:contents">
					{#if personaLabel}
						<span
							class="max-w-[45%] shrink-0 truncate text-xs leading-4 font-medium text-muted-foreground sm:hidden"
							title="Persona: {personaLabel}"
						>
							{personaLabel}
						</span>
						<!-- Wide enough to absorb the picker's negative margin below. -->
						<span
							class="pr-2.5 pl-1 text-xs leading-4 text-muted-foreground/60 sm:hidden"
							aria-hidden="true">·</span
						>
					{/if}
					<!-- Quiet so the title leads; the provider stays in the tooltip and the list. On phones: a small "model ⌄" line, pulled left by
					     its padding so the logo lines up with the title. Its invisible ::after fills
					     the whole title block (the positioned wrapper), so tapping the title opens it
					     too; the block dims as feedback and takes the focus ring. -->
					<ModelPicker
						{groups}
						{mappings}
						value={currentModelValue}
						onselect={selectModel}
						disabled={saving}
						privateOnly={isPrivate}
						align={isPhone.current ? 'start' : 'end'}
						class="w-auto shrink-0 bg-transparent text-muted-foreground hover:bg-accent hover:text-foreground max-sm:static max-sm:-mx-1.5 max-sm:min-w-0 max-sm:shrink max-sm:gap-0.5 max-sm:self-start max-sm:border-0 max-sm:px-1.5 max-sm:py-0 max-sm:text-xs max-sm:leading-4 max-sm:font-medium max-sm:shadow-none max-sm:after:absolute max-sm:after:-inset-x-1.5 max-sm:after:inset-y-1 max-sm:after:rounded-lg max-sm:after:content-[''] max-sm:hover:bg-transparent max-sm:focus-visible:ring-0 max-sm:focus-visible:after:ring-[3px] max-sm:focus-visible:after:ring-ring/50 max-sm:data-[size=default]:h-auto sm:ml-auto sm:max-w-48 sm:pr-2 sm:data-[size=default]:h-8 md:max-w-60 lg:max-w-64 sm:pointer-coarse:data-[size=default]:h-10 max-sm:[&_[data-model-icon=brand]>*]:size-3 max-sm:[&_[data-model-icon=generic]]:hidden [&_[data-model-source]]:hidden max-sm:[&>svg:last-child]:size-3"
					/>
				</div>
			</div>
			<div class="flex shrink-0 items-center gap-0.5 sm:gap-1">
				{#if hasChatBrowser}
					<Button
						variant="ghost"
						size="icon-sm"
						class="shrink-0 text-muted-foreground hover:text-foreground max-sm:hidden"
						title="Watch the assistant's browser"
						aria-label="Browser preview"
						onclick={() => (chatPreviewOpen = true)}
					>
						<AppWindowIcon />
					</Button>
				{/if}
				{#if canHandoff}
					<Button
						variant="ghost"
						size="sm"
						class="shrink-0 text-muted-foreground hover:text-foreground max-sm:hidden"
						disabled={handoffDisabled}
						title="Hand this chat off to a coding agent"
						aria-label="Hand off to a coding agent"
						onclick={() => (handoffOpen = true)}
					>
						<SquareTerminalIcon />
						<!-- Icon-only until there is room, and whenever the persona badge already crowds the title. -->
						<span class={personaLabel ? 'sr-only' : 'max-lg:sr-only'}>Hand off</span>
					</Button>
				{/if}
			</div>
		{/if}
		<!-- Pill-shaped and 32px tall like the header's other controls. Coding headers are
		     crowded (branch, Create PR), so their labels wait for xl. -->
		{#if view === 'canvas' && ontoggledrawer}
			<!-- Left of the toggle, so switching views never moves the toggle under the pointer. -->
			<Button
				variant="ghost"
				size="icon-sm"
				class="shrink-0 text-muted-foreground hover:text-foreground aria-pressed:bg-accent aria-pressed:text-foreground pointer-coarse:size-10"
				aria-pressed={drawerOpen}
				title={drawerOpen ? 'Hide chat' : 'Show chat'}
				aria-label={drawerOpen ? 'Hide chat' : 'Show chat'}
				onclick={ontoggledrawer}
			>
				<PanelRightIcon />
			</Button>
		{/if}
		<!-- A radio group (arrow keys move between views), pill-shaped and 32px tall like the
		     header's other controls. When crowded only the selected view keeps its label. -->
		{#if showViewToggle}
			<div
				class="ml-1 flex shrink-0 rounded-full border border-border/60 p-0.5"
				role="radiogroup"
				aria-label="View"
				tabindex="-1"
				onkeydown={onViewKeydown}
			>
				{#each VIEWS as option (option.value)}
					{@const selected = view === option.value}
					<button
						type="button"
						role="radio"
						aria-checked={selected}
						tabindex={selected ? 0 : -1}
						title="{option.label} view"
						aria-label={option.label}
						class="flex h-[26px] items-center gap-1.5 rounded-full px-2.5 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background focus-visible:outline-none pointer-coarse:h-9 pointer-coarse:min-w-10 pointer-coarse:justify-center {selected
							? 'bg-accent text-foreground'
							: 'text-muted-foreground hover:text-foreground'}"
						onclick={() => setView(option.value)}
					>
						<option.icon class="size-3.5" aria-hidden="true" />
						<!-- The selected view keeps its label (from sm); the other goes icon-only when crowded. -->
						<span class={selected ? 'max-sm:sr-only' : coding ? 'max-xl:sr-only' : 'max-md:sr-only'}
							>{option.label}</span
						>
					</button>
				{/each}
			</div>
		{/if}
		<!-- Pulled out by the icon's inset so the dots line up with the messages' right edge. -->
		<div class="-mr-2 flex shrink-0">
			<ConversationMenu
				{conversation}
				{coding}
				{contextUsage}
				environmentName={codingEnvironmentName}
				{privateData}
				{onupdated}
				onhandoff={canHandoff && !handoffDisabled ? () => (handoffOpen = true) : undefined}
				oncreatepr={coding && oncreatepr && canCreatePullRequest(coding) ? oncreatepr : undefined}
				onsettings={coding?.environmentId ? () => (codingSettingsOpen = true) : undefined}
				onpreview={coding?.threadId && coding.environmentId
					? () => (codingPreviewOpen = true)
					: hasChatBrowser
						? () => (chatPreviewOpen = true)
						: undefined}
				oncanvas={showViewToggle ? undefined : () => setView('canvas')}
			/>
		</div>
	</div>
</header>

{#if hasChatBrowser}
	<CodingBrowserPreview
		source="chat"
		conversationId={conversation.id}
		bind:open={chatPreviewOpen}
		activity={chatBrowserActivity}
	/>
{/if}

{#if canHandoff}
	<HandoffDialog
		bind:open={handoffOpen}
		conversationId={conversation.id}
		{codingEnvironments}
		{codingAgents}
		{messageCount}
	/>
{/if}
