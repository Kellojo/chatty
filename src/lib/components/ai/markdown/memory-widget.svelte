<script lang="ts">
	import { resolve } from '$app/paths';
	import BrainIcon from '@lucide/svelte/icons/brain';
	import BookmarkPlusIcon from '@lucide/svelte/icons/bookmark-plus';
	import PencilLineIcon from '@lucide/svelte/icons/pencil-line';
	import EraserIcon from '@lucide/svelte/icons/eraser';
	import ArrowUpRightIcon from '@lucide/svelte/icons/arrow-up-right';
	import UsersIcon from '@lucide/svelte/icons/users';
	import type { Component } from 'svelte';
	import WidgetCard from './widget-card.svelte';

	/**
	 * A ```memory fence: a quiet receipt for long-term memory writes
	 * (create_concept / update_concept / delete_concept / remember_preference), so the user sees
	 * what the assistant remembered. One card can carry several writes.
	 */
	type Action = 'created' | 'updated' | 'deleted';
	type Item = {
		action: Action;
		path: string;
		title: string;
		snippet: string | null;
		shared: boolean;
	};

	type Props = {
		code: string;
		isIncomplete: boolean;
	};

	let { code, isIncomplete }: Props = $props();

	const rec = (v: unknown): Record<string, unknown> | null =>
		typeof v === 'object' && v !== null && !Array.isArray(v)
			? (v as Record<string, unknown>)
			: null;
	const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);

	const ACTIONS: Record<string, Action> = {
		created: 'created',
		create: 'created',
		remembered: 'created',
		updated: 'updated',
		update: 'updated',
		deleted: 'deleted',
		delete: 'deleted',
		forgot: 'deleted'
	};

	/** "people/jane-doe.md" → "Jane Doe", for items without a title. */
	function titleFromPath(path: string): string {
		const name = (path.split('/').pop() ?? path).replace(/\.md$/i, '').replace(/[-_]+/g, ' ');
		return name.replace(/\b\w/g, (c) => c.toUpperCase());
	}

	function parseItem(v: unknown): Item | null {
		const r = rec(v);
		const path = str(r?.path);
		if (!r || !path) return null;
		return {
			action: ACTIONS[String(r.action ?? '').toLowerCase()] ?? 'updated',
			path,
			title: str(r.title) ?? titleFromPath(path),
			snippet: str(r.snippet) ?? str(r.description),
			shared: r.scope === 'shared'
		};
	}

	const items = $derived.by((): Item[] | null => {
		if (isIncomplete) return null;
		try {
			const parsed: unknown = JSON.parse(code);
			const list = Array.isArray(parsed) ? parsed : (rec(parsed)?.items ?? [parsed]);
			if (!Array.isArray(list)) return null;
			const out = list.map(parseItem).filter((i): i is Item => i !== null);
			return out.length ? out : null;
		} catch {
			return null;
		}
	});

	// One neutral tile for every action, like the other widgets' rows: the icon and label say which.
	const STYLE: Record<Action, { label: string; icon: Component<{ class?: string }> }> = {
		created: { label: 'Remembered', icon: BookmarkPlusIcon },
		updated: { label: 'Updated', icon: PencilLineIcon },
		deleted: { label: 'Forgot', icon: EraserIcon }
	};

	const memoryHref = resolve('/memory');
	/** A forgotten concept is gone from the memory page, so "open" would overpromise. */
	const allForgotten = $derived(items?.every((i) => i.action === 'deleted') ?? false);

	const SUMMARY_WORDS: Record<Action, string> = {
		created: 'remembered',
		updated: 'updated',
		deleted: 'forgotten'
	};
	/** "2 remembered · 1 updated · 1 forgotten" under the header when there are several writes. */
	const summary = $derived(
		(['created', 'updated', 'deleted'] as const)
			.map((a) => [a, items?.filter((i) => i.action === a).length ?? 0] as const)
			.filter(([, n]) => n > 0)
			.map(([a, n]) => `${n} ${SUMMARY_WORDS[a]}`)
			.join(' · ')
	);
</script>

{#snippet sharedPill(cls: string)}
	<span
		class="items-center gap-1 rounded-full bg-foreground/[0.08] px-1.5 text-[11px] leading-4 font-medium text-foreground/75 {cls}"
		title="Shared memory"><UsersIcon class="size-3" aria-hidden="true" /><span>Shared</span></span
	>
{/snippet}

{#snippet openLink()}
	{@const verb = allForgotten ? 'View' : 'Open'}
	<!-- A quiet text link in the header, the size of the other widgets' header meta. -->
	<a
		href={memoryHref}
		aria-label="{verb} memory page"
		title="{verb} memory page"
		class="-mr-1 inline-flex min-h-8 items-center gap-0.5 rounded-md px-1 font-medium text-muted-foreground underline-offset-2 transition-colors hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
	>
		{verb} memory
		<ArrowUpRightIcon class="size-3.5" aria-hidden="true" />
	</a>
{/snippet}

<WidgetCard
	icon={BrainIcon}
	status={items ? 'ready' : isIncomplete ? 'loading' : 'error'}
	loadingLabel="Saving to memory…"
	errorLabel="Could not show this memory"
	raw={code}
	title="Memory"
	subtitle={items && items.length > 1 ? summary : null}
	meta={items ? openLink : null}
	divided={false}
	class="@container"
>
	{#if items}
		<ul class="flex flex-col pb-2.5" aria-label="Memory changes">
			{#each items as item, i (`${item.path}:${i}`)}
				{@const style = STYLE[item.action]}
				{@const Icon = style.icon}
				<li class="flex min-w-0 items-start gap-4 px-4 py-1.5">
					<!-- A smaller tile than the header's, centred under it, so rows don't compete with
					     the header; text still starts at the header title's x. -->
					<div
						class="-mt-0.5 ml-1 flex size-6 shrink-0 items-center justify-center rounded-md bg-muted/60 text-muted-foreground"
						aria-hidden="true"
					>
						<Icon class="size-3.5" />
					</div>
					<div class="flex min-w-0 flex-1 flex-col">
						<p class="flex min-w-0 items-baseline gap-1.5 text-sm leading-5">
							<span class="shrink-0 text-muted-foreground">{style.label}</span>
							<span
								class="truncate font-medium {item.action === 'deleted'
									? 'text-muted-foreground line-through decoration-muted-foreground/60'
									: 'text-foreground'}"
								title="{item.title} · {item.path}">{item.title}</span
							>
							{#if item.shared}
								{@render sharedPill('hidden shrink-0 self-center @md:inline-flex')}
							{/if}
						</p>
						{#if item.snippet || item.shared}
							<!-- Narrow cards: the Shared pill leads the snippet so the title keeps its room. -->
							<p
								class="text-xs leading-4 text-pretty text-muted-foreground {items.length === 1
									? 'line-clamp-3 @md:line-clamp-2'
									: 'line-clamp-2 @md:line-clamp-1'} {item.action === 'deleted'
									? 'opacity-80'
									: ''}"
								title={item.snippet}
							>
								{#if item.shared}{@render sharedPill(
										'mr-1 inline-flex align-[-3px] @md:hidden'
									)}{/if}{item.snippet ?? ''}
							</p>
						{/if}
					</div>
				</li>
			{/each}
		</ul>
	{/if}
</WidgetCard>
