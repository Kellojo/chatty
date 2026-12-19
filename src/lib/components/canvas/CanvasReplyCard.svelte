<script lang="ts">
	import XIcon from '@lucide/svelte/icons/x';
	import CheckIcon from '@lucide/svelte/icons/check';
	import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
	import LoaderIcon from '@lucide/svelte/icons/loader-circle';
	import PanelRightOpenIcon from '@lucide/svelte/icons/panel-right-open';
	import ScanSearchIcon from '@lucide/svelte/icons/scan-search';
	import { Button } from '$lib/components/ui/button/index.js';

	/**
	 * The latest reply over the canvas's floating composer (PLAN.md §3.1). While the agent works it
	 * says what step it is on and its newest update; once done, its closing words with Show changes
	 * and Open chat. Folded to its status row while the user works on the board.
	 * Start and finish are announced by ChatView's status region; the step line here is polite-live.
	 */
	let {
		text,
		activity = null,
		streaming = false,
		folded = false,
		canShowChanges = false,
		onshowchanges,
		onopenchat,
		ondismiss,
		onunfold
	}: {
		text: string;
		/** The step in progress, e.g. "Write canvas page · Today - mobile". */
		activity?: string | null;
		/** The reply is still arriving. */
		streaming?: boolean;
		folded?: boolean;
		canShowChanges?: boolean;
		onshowchanges: () => void;
		onopenchat: () => void;
		ondismiss: () => void;
		onunfold: () => void;
	} = $props();

	let expanded = $state(false);
	let bodyEl = $state<HTMLElement | null>(null);
	let overflows = $state(false);

	const body = $derived(text.trim());
	const status = $derived(
		streaming
			? (activity ?? (body ? 'Working…' : 'Thinking…'))
			: folded && body
				? `Done · ${body}`
				: 'Done'
	);

	// Clamped: does it need "More"? Expanded: does it scroll (and so take keyboard focus)?
	let scrolls = $state(false);
	$effect(() => {
		const el = bodyEl;
		void body;
		if (!el) return;
		const open = expanded;
		const measure = () => {
			const over = el.scrollHeight > el.clientHeight + 1;
			if (open) scrolls = over;
			else overflows = over;
		};
		measure();
		const observer = new ResizeObserver(measure);
		observer.observe(el);
		return () => observer.disconnect();
	});

	const iconButton =
		'size-8 shrink-0 text-muted-foreground hover:text-foreground sm:size-7 [&_svg]:size-3.5';
</script>

<div
	class="mb-2.5 rounded-2xl border bg-popover text-popover-foreground shadow-lg dark:shadow-black/60"
	role="group"
	aria-label={streaming ? 'Reply in progress' : 'Latest reply'}
	aria-busy={streaming}
	onpointerenter={(e) => {
		// A tap on touch would unfold it by accident; touch unfolds on focus instead.
		if (e.pointerType === 'mouse') onunfold();
	}}
	onfocusin={onunfold}
>
	<div class="flex items-center gap-2 py-1.5 pr-1 pl-3">
		<span
			class="flex size-5 shrink-0 items-center justify-center rounded-full {streaming
				? 'text-muted-foreground'
				: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'}"
			aria-hidden="true"
		>
			{#if streaming}
				<LoaderIcon class="size-4 animate-spin motion-reduce:animate-none" />
			{:else}
				<CheckIcon class="size-3" strokeWidth={3} />
			{/if}
		</span>
		<span
			class="min-w-0 flex-1 truncate text-xs font-medium {streaming
				? 'text-foreground/90'
				: 'text-foreground/80'}"
			title={status}
			aria-live={streaming ? 'polite' : 'off'}
			aria-atomic="true"
		>
			{status}
		</span>
		{#if !folded && canShowChanges}
			<Button
				variant="secondary"
				size="sm"
				class="h-8 gap-1.5 px-2.5 text-xs sm:h-7"
				title="Show changes on the board"
				onclick={onshowchanges}
			>
				<ScanSearchIcon class="size-3.5" />
				<span class="sm:hidden">Changes</span>
				<span class="max-sm:hidden">Show changes</span>
			</Button>
		{/if}
		<Button
			variant="ghost"
			size="icon"
			class={iconButton}
			aria-label="Open chat"
			title="Open chat"
			onclick={onopenchat}
		>
			<PanelRightOpenIcon />
		</Button>
		<Button
			variant="ghost"
			size="icon"
			class={iconButton}
			aria-label="Dismiss"
			title="Dismiss"
			onclick={ondismiss}
		>
			<XIcon />
		</Button>
	</div>
	{#if body && !folded}
		<div
			class="relative border-t px-3 pt-2 {expanded
				? 'pb-8'
				: 'pb-3'} text-[13px] leading-snug {streaming
				? 'text-foreground/80'
				: 'text-popover-foreground'}"
		>
			{#if expanded}
				<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
				<p
					bind:this={bodyEl}
					class="max-h-60 overflow-y-auto break-words whitespace-pre-line"
					role={scrolls ? 'region' : undefined}
					aria-label={scrolls ? 'Full reply' : undefined}
					tabindex={scrolls ? 0 : undefined}
				>
					{body}
				</p>
				<button
					type="button"
					class="absolute right-3 bottom-2.5 inline-flex items-center gap-0.5 rounded text-xs font-medium text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
					aria-expanded="true"
					onclick={() => (expanded = false)}
				>
					Less <ChevronDownIcon class="size-3.5 rotate-180" />
				</button>
			{:else}
				<p bind:this={bodyEl} class="line-clamp-2 break-words whitespace-pre-line">{body}</p>
				{#if overflows}
					<!-- Sits over the end of the second line, fading the text out under it. -->
					<button
						type="button"
						class="absolute right-3 bottom-3 inline-flex items-center gap-0.5 rounded-md bg-linear-to-r from-transparent via-popover via-60% to-popover pl-16 text-xs leading-snug font-medium text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
						aria-expanded="false"
						onclick={() => (expanded = true)}
					>
						More<span class="sr-only"> of the reply</span>
						<ChevronDownIcon class="size-3.5" />
					</button>
				{/if}
			{/if}
		</div>
	{/if}
</div>
