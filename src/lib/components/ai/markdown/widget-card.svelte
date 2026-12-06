<script lang="ts">
	import type { Component, Snippet } from 'svelte';
	import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
	import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
	import { cn } from '$lib/utils.js';
	import { getWidgetIssue } from './widget-issue.js';

	/**
	 * Shared shell for the rich ```fence widgets in chat (weather, chart, map,
	 * chats, …): one card style, header, loading skeleton and error state, so
	 * the widgets read like the rest of the app's cards.
	 */
	let {
		icon: Icon,
		title,
		subtitle,
		meta,
		status = 'ready',
		loadingLabel = 'Loading…',
		errorLabel = 'Could not render this block',
		divided = true,
		skeletonClass,
		skeleton,
		raw,
		reason,
		details,
		tileClass,
		class: className,
		children
	}: {
		icon: Component<{ class?: string }>;
		/** Header title; without it the header is omitted. */
		title?: string | null;
		subtitle?: string | null;
		/** Quiet text or controls at the right of the header. */
		meta?: Snippet | string | null;
		status?: 'loading' | 'error' | 'ready';
		loadingLabel?: string;
		errorLabel?: string;
		/** Draw a hairline between the header and the body. */
		divided?: boolean;
		/** Height placeholder while loading, roughly the finished widget's body, so content below doesn't jump. */
		skeletonClass?: string;
		/** The skeleton's placeholder shapes, sketching the finished body (pins on a map, a forecast row); else list rows. */
		skeleton?: Snippet;
		/** The fence's raw text, offered in the error state so nothing is lost. */
		raw?: string;
		/** The error state's plain-language cause; else the OpenUI program's, else a generic one. */
		reason?: string;
		/** What the error state's "Show details" holds instead of `raw`. */
		details?: Snippet;
		/** Extra classes for the header icon tile (e.g. a per-widget tint); not applied in the error state. */
		tileClass?: string;
		class?: string;
		children?: Snippet;
	} = $props();

	// Inside an OpenUI program: its reason for the failure, and the error card reports it alone.
	const issue = getWidgetIssue();
	$effect(() => {
		if (status === 'error' && issue) return issue.claim();
	});
</script>

{#snippet tile(error = false)}
	<div
		class={cn(
			'relative flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground',
			!error && tileClass
		)}
		aria-hidden="true"
	>
		<Icon class="size-4" />
		{#if error}
			<!-- The widget's own icon says what failed; a small mark says that it did, without shouting. -->
			<span
				class="absolute -right-1.5 -bottom-1.5 flex size-4 items-center justify-center rounded-full bg-card ring-2 ring-card"
			>
				<CircleAlertIcon class="size-4 text-warning-foreground dark:text-warning-foreground/80" />
			</span>
		{/if}
	</div>
{/snippet}

<section
	data-widget-card
	class={cn(
		'my-4 w-full min-w-0 overflow-hidden rounded-2xl border border-border/60 bg-card text-card-foreground shadow-xs',
		className
	)}
	aria-busy={status === 'loading' || undefined}
>
	{#if status === 'loading'}
		<!-- Laid out like the finished header (same tile, same two lines), so nothing shifts when it lands. -->
		<div
			class={cn(
				'flex min-w-0 items-center gap-3 px-4 py-3',
				divided && skeletonClass && 'border-b border-border/60'
			)}
		>
			{@render tile()}
			<div class="flex min-h-9 min-w-0 flex-1 flex-col justify-center">
				<span class="text-sm leading-5 text-muted-foreground">{loadingLabel}</span>
			</div>
		</div>
		{#if skeletonClass}
			<div class={cn('px-4 pb-4', divided && 'pt-4')} aria-hidden="true" data-widget-skeleton>
				<div
					class={cn(
						'widget-shimmer relative flex flex-col gap-4 overflow-hidden rounded-xl bg-muted/40 p-4 dark:bg-muted/25',
						!skeleton && 'widget-fade',
						skeletonClass
					)}
				>
					{#if skeleton}
						{@render skeleton()}
					{:else}
						{#each { length: 8 }, i (i)}
							<div class="flex shrink-0 items-center gap-3">
								<div class="widget-bone size-8 shrink-0 rounded-lg"></div>
								<div class="flex flex-1 flex-col gap-1.5">
									<div
										class="widget-bone h-2.5 rounded-full"
										style:width="{[60, 45, 70, 50][i % 4]}%"
									></div>
									<div
										class="widget-bone h-2 rounded-full opacity-70"
										style:width="{[35, 30, 40, 25][i % 4]}%"
									></div>
								</div>
							</div>
						{/each}
					{/if}
				</div>
			</div>
		{/if}
	{:else if status === 'error'}
		<div class="flex flex-col gap-1 px-4 py-3" role="status">
			<div class="flex items-center gap-3">
				{@render tile(true)}
				<div class="flex min-h-9 min-w-0 flex-col justify-center">
					<span class="text-sm leading-5 font-medium">{errorLabel}</span>
					<span class="text-xs leading-4 text-muted-foreground" data-widget-error-reason
						>{reason ??
							issue?.reason ??
							'Part of the reply wasn’t in a shape this widget can show.'}</span
					>
				</div>
			</div>
			{#if details || raw?.trim()}
				<details class="group/details -mb-1 ml-11 text-xs" data-widget-error-details>
					<summary
						class="-ml-1 flex min-h-8 w-fit cursor-pointer list-none items-center gap-1 rounded-md px-1 font-medium text-muted-foreground select-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none [&::-webkit-details-marker]:hidden"
					>
						<ChevronRightIcon
							class="size-3.5 transition-transform group-open/details:rotate-90 motion-reduce:transition-none"
							aria-hidden="true"
						/>
						Show details
					</summary>
					<div class="mt-2">
						{#if details}
							{@render details()}
						{:else}
							<pre
								class="max-h-48 overflow-auto rounded-lg bg-muted/50 p-2.5 font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-muted-foreground">{raw}</pre>
						{/if}
					</div>
				</details>
			{/if}
		</div>
	{:else}
		{#if title}
			<header
				class={cn(
					'flex min-w-0 items-center gap-3 px-4 py-3',
					divided && 'border-b border-border/60'
				)}
			>
				{@render tile()}
				<!-- Room for a subtitle line either way, so every widget's header is the same height. -->
				<div class="flex min-h-9 min-w-0 flex-1 flex-col justify-center">
					<h3 class="truncate text-sm leading-5 font-semibold" {title}>{title}</h3>
					{#if subtitle}
						<p class="truncate text-xs leading-4 text-muted-foreground" title={subtitle}>
							{subtitle}
						</p>
					{/if}
				</div>
				{#if typeof meta === 'string'}
					<span class="shrink-0 text-xs text-muted-foreground tabular-nums">{meta}</span>
				{:else if meta}
					<div class="flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
						{@render meta()}
					</div>
				{/if}
			</header>
		{/if}
		{@render children?.()}
	{/if}
</section>

<style>
	/* A soft highlight sweeping across the skeleton: it reads as "on its way", not as broken. */
	.widget-shimmer {
		position: relative;
		overflow: hidden;
	}
	.widget-shimmer::after {
		content: '';
		position: absolute;
		inset: 0;
		background: linear-gradient(
			90deg,
			transparent 0%,
			color-mix(in oklab, var(--color-foreground) 7%, transparent) 50%,
			transparent 100%
		);
		transform: translateX(-100%);
		animation: widget-shimmer 1.8s ease-in-out infinite;
	}
	@keyframes widget-shimmer {
		to {
			transform: translateX(100%);
		}
	}
	/* Rows that don't fit fade out at the bottom instead of being cut in half. */
	.widget-fade {
		mask-image: linear-gradient(to bottom, black 70%, transparent);
	}
	/* A placeholder shape: visible on the tinted skeleton in both themes. */
	:global(.widget-bone) {
		background: color-mix(in oklab, var(--color-muted-foreground) 16%, transparent);
	}
	:global(.dark .widget-bone) {
		background: color-mix(in oklab, var(--color-muted-foreground) 24%, transparent);
	}
	@media (prefers-reduced-motion: reduce) {
		.widget-shimmer::after {
			animation: none;
			display: none;
		}
	}
</style>
