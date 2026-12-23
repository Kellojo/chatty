<script lang="ts">
	import { toast } from 'svelte-sonner';
	import ModelPicker from './ModelPicker.svelte';
	import CodingTaskBar from './CodingTaskBar.svelte';
	import ConversationMenu, { type ContextUsage } from './ConversationMenu.svelte';
	import Lazy from './Lazy.svelte';
	import PrivateChatBadge from './PrivateChatBadge.svelte';
	import CodingStatusLabel from './CodingStatusLabel.svelte';
	import DiffStat from './DiffStat.svelte';
	import LockIcon from '@lucide/svelte/icons/lock';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import MessageSquareIcon from '@lucide/svelte/icons/message-square';
	import LayoutDashboardIcon from '@lucide/svelte/icons/layout-dashboard';
	import PanelRightIcon from '@lucide/svelte/icons/panel-right';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Badge } from '$lib/components/ui/badge/index.js';
	import { getSidebarState } from './sidebar-state.svelte.js';
	import { decodeModelRef, encodeModelRef, mappingModelRef } from '$lib/model-ref.js';
	import { modelPicker } from '$lib/state/shortcuts.js';
	import type {
		Agent,
		Conversation,
		ModelMapping,
		PickerModelGroup,
		PrivateDataStatus
	} from '$lib/types.js';
	import { PRIVATE_DATA_OFF, mappingTrusted, trustedProviderIds } from '$lib/private-data.js';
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
		onviewchange,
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
		/** How full the model's context is after the latest reply; shown in the title's menu. */
		contextUsage?: ContextUsage | null;
		/** Chat or canvas view of this conversation; the toggle switches it through `?view=`. */
		view?: 'chat' | 'canvas';
		/** The user switched the view. */
		onviewchange?: (view: 'chat' | 'canvas') => void;
		/** Canvas view: whether the chat drawer is open. */
		drawerOpen?: boolean;
		/** Canvas view: opens or closes the chat drawer. */
		ontoggledrawer?: () => void;
		onupdated: (c: Conversation) => void;
	} = $props();

	let handoffOpen = $state(false);
	let menuOpen = $state(false);
	// Coding-task dialogs, opened from the title's menu or the task bar.
	let codingSettingsOpen = $state(false);
	let codingPreviewOpen = $state(false);
	let codingDiffOpen = $state(false);
	/** A plain chat's browser preview. */
	let chatPreviewOpen = $state(false);
	const hasChatBrowser = $derived(!coding && (chatBrowserUsed || !!chatBrowserActivity));
	const isPrivate = $derived(privateData.enabled && conversation.private);
	const canHandoff = $derived(
		!coding && (codingEnvironments.length > 0 || codingAgents.length > 0)
	);

	let saving = $state(false);

	const sidebar = getSidebarState();
	// Room for the floating sidebar button, only as much as it overlaps the centred
	// column: 2.5rem on phones, 3rem on desktop (+ the column's 1rem padding) when the
	// column touches the left edge, shrinking to nothing once the margin beside the
	// column clears the button (and a gap after it).
	// Phones only: desktop always has the rail, so the button never floats there.
	const sidebarOffset =
		sidebar === undefined ? '' : 'max-md:pl-[min(2.5rem,max(0px,calc(3.5rem_-_(100%_-_48rem)/2)))]';

	const defaultModelValue = $derived(defaultModel ? encodeModelRef(defaultModel) : '');
	const currentModelValue = $derived(
		conversation.providerId && conversation.modelId
			? encodeModelRef({ providerId: conversation.providerId, modelId: conversation.modelId })
			: defaultModelValue
	);

	/** The model as the phone subtitle and menu name it; `trusted` matters in private chats. */
	const currentModel = $derived.by(() => {
		const trustedIds = trustedProviderIds(groups);
		const mapping = mappings.find((m) => encodeModelRef(mappingModelRef(m)) === currentModelValue);
		if (mapping) return { name: mapping.name, trusted: mappingTrusted(mapping, trustedIds) };
		for (const { provider, models } of groups) {
			const model = models.find((m) => encodeModelRef(m) === currentModelValue);
			if (model) return { name: model.displayName, trusted: trustedIds.has(provider.id) };
		}
		return currentModelValue
			? { name: decodeModelRef(currentModelValue).modelId || currentModelValue, trusted: false }
			: null;
	});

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

	// The Chat | Canvas toggle only shows in a chat that uses a canvas: one it has (made by the user
	// or the model), or the one open now. Any other chat opens one from the title's menu or the palette.
	let openedCanvas = $state(false);
	$effect.pre(() => {
		if (view === 'canvas') openedCanvas = true;
	});
	const showViewToggle = $derived(conversation.hasBoard || view === 'canvas' || openedCanvas);

	function setView(next: 'chat' | 'canvas') {
		if (next === view) return;
		onviewchange?.(next);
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

	/** The task has a T3 thread, so its changed files and browser can be opened. */
	const hasCodingThread = $derived(!!coding?.threadId && !!coding.environmentId);
	const hasCodingChanges = $derived(
		!!coding?.diff && (coding.diff.insertions > 0 || coding.diff.deletions > 0)
	);

	const personaLabel = $derived(
		conversation.agentId
			? (personas?.find((p) => p.id === conversation.agentId)?.name ?? null)
			: null
	);
</script>

<!-- The second line under the title, on phones only. -->
{#snippet subtitle()}
	{#if coding}
		<CodingStatusLabel {coding} />
		<DiffStat diff={coding.diff} />
	{:else}
		{#if isPrivate}
			<span class="flex shrink-0 items-center gap-1 text-emerald-800 dark:text-emerald-300">
				<LockIcon class="size-3" aria-hidden="true" />
				Private
			</span>
		{/if}
		{#if personaLabel}
			<span class="max-w-[45%] shrink-0 truncate font-medium">{personaLabel}</span>
		{/if}
		{#if currentModel}
			{#if isPrivate && !currentModel.trusted}
				<TriangleAlertIcon
					class="size-3 shrink-0 text-amber-600 dark:text-amber-400"
					aria-hidden="true"
				/>
				<span class="sr-only">Not trusted with private data:</span>
			{/if}
			<span class="truncate">{currentModel.name}</span>
		{/if}
	{/if}
{/snippet}

<!-- Same centred column as the messages, so the header reads as part of the chat. -->
<!-- On the canvas it floats over the board, see-through. -->
<header
	class="shrink-0 {sidebarOffset} {view === 'canvas'
		? 'relative z-20 bg-background/60 backdrop-blur-md'
		: ''}"
>
	<div
		class="relative isolate mx-auto flex h-12 w-full max-w-3xl center-in-viewport items-center gap-2 px-4 md:h-14"
	>
		<!-- The title opens everything about the chat; only what changes, or gets changed
		     often, sits beside it. -->
		<div class="flex min-w-0 max-sm:flex-1">
			<ConversationMenu
				{conversation}
				{coding}
				{contextUsage}
				bind:open={menuOpen}
				subtitle={!coding || coding.status !== 'idle' || hasCodingChanges ? subtitle : undefined}
				modelName={currentModel?.name}
				environmentName={codingEnvironmentName}
				{privateData}
				{onupdated}
				onhandoff={canHandoff && !handoffDisabled ? () => (handoffOpen = true) : undefined}
				oncreatepr={coding && oncreatepr && canCreatePullRequest(coding) ? oncreatepr : undefined}
				onchanges={hasCodingThread && hasCodingChanges ? () => (codingDiffOpen = true) : undefined}
				onmodel={coding || saving ? undefined : () => modelPicker()?.()}
				onsettings={coding?.environmentId ? () => (codingSettingsOpen = true) : undefined}
				onpreview={hasCodingThread
					? () => (codingPreviewOpen = true)
					: hasChatBrowser
						? () => (chatPreviewOpen = true)
						: undefined}
				oncanvas={showViewToggle ? undefined : () => setView('canvas')}
			/>
		</div>
		{#if coding}
			<CodingTaskBar
				{coding}
				{oncreatepr}
				bind:settingsOpen={codingSettingsOpen}
				bind:previewOpen={codingPreviewOpen}
				bind:diffOpen={codingDiffOpen}
				hidePrOnPhone={showViewToggle}
				onfailure={() => (menuOpen = true)}
				browserActivity={codingBrowserActivity}
			/>
		{:else}
			{#if isPrivate}
				<PrivateChatBadge reason={conversation.privateReason} class="max-sm:hidden" />
			{/if}
			{#if personaLabel}
				<Badge variant="secondary" class="shrink-0 max-sm:hidden" title="Persona">
					{personaLabel}
				</Badge>
			{/if}
			<!-- Phones: an invisible trigger behind the title, which only anchors the list the
			     menu's "Change model…" and the shortcut open. It keeps its focus ring. -->
			<ModelPicker
				{groups}
				{mappings}
				value={currentModelValue}
				onselect={selectModel}
				disabled={saving}
				privateOnly={isPrivate}
				align="end"
				class="ml-auto w-auto shrink-0 bg-transparent text-muted-foreground hover:bg-accent hover:text-foreground max-sm:pointer-events-none max-sm:absolute max-sm:inset-x-4 max-sm:inset-y-1 max-sm:-z-10 max-sm:*:opacity-0 sm:max-w-48 sm:pr-2 sm:data-[size=default]:h-8 md:max-w-60 lg:max-w-64 sm:pointer-coarse:data-[size=default]:h-10 [&_[data-model-source]]:hidden {showViewToggle
					? ''
					: 'sm:-mr-2'}"
			/>
		{/if}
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
		     header's other controls. -->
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
						<!-- The selected view keeps its label (from sm); the other is icon-only, which leaves the title its room. -->
						<span class={selected ? 'max-sm:sr-only' : 'sr-only'}>{option.label}</span>
					</button>
				{/each}
			</div>
		{/if}
	</div>
</header>

{#if hasChatBrowser}
	<Lazy when load={() => import('./CodingBrowserPreview.svelte')}>
		{#snippet children(CodingBrowserPreview)}
			<CodingBrowserPreview
				source="chat"
				conversationId={conversation.id}
				bind:open={chatPreviewOpen}
				activity={chatBrowserActivity}
			/>
		{/snippet}
	</Lazy>
{/if}

{#if canHandoff}
	<Lazy when={handoffOpen} load={() => import('./HandoffDialog.svelte')}>
		{#snippet children(HandoffDialog)}
			<HandoffDialog
				bind:open={handoffOpen}
				conversationId={conversation.id}
				{codingEnvironments}
				{codingAgents}
				{messageCount}
			/>
		{/snippet}
	</Lazy>
{/if}
