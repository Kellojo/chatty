<script lang="ts">
	import AppWindowIcon from '@lucide/svelte/icons/app-window';
	import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
	import { mode } from 'mode-watcher';
	import * as DropdownMenu from '$lib/components/ui/dropdown-menu/index.js';
	import { HTML_TITLE_BAR, htmlPageSize, type BoardItem } from '$lib/boards/items.js';
	import { currentHostContext } from '$lib/components/app/html-render-theme.js';
	import AiBadge from './AiBadge.svelte';

	let {
		item,
		boardId,
		live,
		picture,
		readOnly,
		interacting,
		onversion
	}: {
		item: BoardItem;
		boardId: string;
		/** Whether this item may run a live iframe (a limited number do; others show a picture or a title card). */
		live: boolean;
		/** Shows a picture of the page, this large, until it is live, rather than only its title. */
		picture: 'small' | 'large' | null;
		/** Shows the version without the menu that switches it (a change for everyone). */
		readOnly: boolean;
		interacting: boolean;
		onversion: (n: number) => void;
	} = $props();

	const title = $derived(String(item.props.title || 'Untitled page'));
	const n = $derived(item.html?.n ?? 1);
	const count = $derived(item.html?.count ?? 1);
	const page = $derived(htmlPageSize(item));
	const base = $derived(
		`/api/boards/${encodeURIComponent(boardId)}/items/${encodeURIComponent(item.id)}`
	);
	const src = $derived(`${base}/html?v=${n}`);
	const pictureSrc = $derived(
		`${base}/picture?v=${n}&theme=${mode.current === 'dark' ? 'dark' : 'light'}&size=${Math.round(page.w)}x${Math.round(page.h)}${picture === 'large' ? '&large' : ''}`
	);
	/** The picture that couldn't be loaded (no browser on the server): the title card stays. */
	let failedPicture = $state<string | null>(null);

	let frame = $state<HTMLIFrameElement | null>(null);
	let loaded = $state(false);

	// Pages from a coding agent's html_render style themselves from the host's theme (T3's
	// protocol); other pages ignore the message. Opaque origin, so addressed as '*'.
	function sendTheme() {
		frame?.contentWindow?.postMessage(currentHostContext(mode.current === 'dark'), '*');
	}

	$effect(() => {
		if (!live && !interacting) loaded = false;
	});

	$effect(() => {
		void mode.current;
		if (!loaded) return;
		const id = requestAnimationFrame(sendTheme);
		return () => cancelAnimationFrame(id);
	});
</script>

{#if interacting}
	<div
		class="absolute -top-8 right-0 rounded-md bg-info px-2 py-1 text-[11.5px] font-medium whitespace-nowrap text-white"
	>
		Interacting · Esc to exit
	</div>
{/if}
<div
	class="flex size-full flex-col overflow-hidden rounded-xl border border-border bg-card shadow-[0_1px_2px_oklch(0_0_0/6%),0_4px_16px_oklch(0_0_0/8%)]"
>
	<div
		class="flex shrink-0 items-center gap-1.5 border-b border-border pr-1.5 pl-2.5 text-xs font-medium text-muted-foreground"
		style:height="{HTML_TITLE_BAR}px"
	>
		<AppWindowIcon class="size-3.5 shrink-0" />
		<span class="truncate text-foreground">{title}</span>
		<span class="flex-1"></span>
		{#if item.aiTurnId}<AiBadge />{/if}
		{#if count > 1 && !readOnly}
			<DropdownMenu.Root>
				<DropdownMenu.Trigger
					data-canvas-ignore
					class="inline-flex items-center gap-0.5 rounded-md bg-muted px-1.5 py-0.5 text-[11px] font-medium text-foreground hover:bg-accent"
					aria-label="Version {n} of {count}. Switch version"
				>
					v{n} of {count}
					<ChevronDownIcon class="size-3" />
				</DropdownMenu.Trigger>
				<DropdownMenu.Content align="end" class="min-w-40">
					<DropdownMenu.Label>Versions</DropdownMenu.Label>
					<DropdownMenu.RadioGroup
						value={String(n)}
						onValueChange={(v) => {
							const next = Number(v);
							if (next && next !== n) onversion(next);
						}}
					>
						{#each Array.from({ length: count }, (_, i) => count - i) as v (v)}
							<DropdownMenu.RadioItem value={String(v)}>
								Version {v}{v === count ? ' (latest)' : ''}
							</DropdownMenu.RadioItem>
						{/each}
					</DropdownMenu.RadioGroup>
				</DropdownMenu.Content>
			</DropdownMenu.Root>
		{:else}
			<span class="rounded-md bg-muted px-1.5 py-0.5 text-[11px] text-foreground">v{n}</span>
		{/if}
	</div>
	<div class="relative min-h-0 flex-1 bg-white">
		{#if live || interacting}
			<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
			<iframe
				bind:this={frame}
				{src}
				{title}
				onload={() => {
					loaded = true;
					sendTheme();
				}}
				class="block size-full border-0"
				sandbox="allow-scripts allow-forms allow-downloads"
				referrerpolicy="no-referrer"
				loading="lazy"
				tabindex={interacting ? 0 : -1}
			></iframe>
		{:else}
			<div
				class="flex size-full flex-col items-center justify-center gap-2 bg-muted p-4 text-center text-muted-foreground"
			>
				<AppWindowIcon class="size-6" />
				<span class="line-clamp-3 text-sm font-medium text-foreground">{title}</span>
				<span class="text-xs">v{n} · {Math.round(page.w)}×{Math.round(page.h)}</span>
			</div>
		{/if}
		{#if picture && failedPicture !== pictureSrc && !((live || interacting) && loaded)}
			<!-- Over the title card until the picture has loaded, then over the page until that has. -->
			<img
				src={pictureSrc}
				alt=""
				loading="lazy"
				decoding="async"
				draggable="false"
				class="pointer-events-none absolute inset-0 size-full object-cover object-top"
				onerror={() => (failedPicture = pictureSrc)}
			/>
		{/if}
		{#if !interacting}
			<!-- Keeps clicks on the board (select, drag) until the user enters Interact mode. -->
			<div class="absolute inset-0" data-html-shield></div>
		{/if}
	</div>
</div>
