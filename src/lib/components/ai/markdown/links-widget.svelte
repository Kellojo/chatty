<script lang="ts">
	import { getContext } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import LibraryBigIcon from '@lucide/svelte/icons/library-big';
	import WidgetCard from './widget-card.svelte';
	import LinkSafetyModal from './link-safety-modal.svelte';
	import { inlineImageUrl } from './image-url.js';
	import { sourceKey, type SourceIndex } from '$lib/source-cards.js';

	/**
	 * A ```links fence: an answer's sources as a footnote line under it. Payload:
	 * `{ title?, links: [{ url, title?, site?, description?, favicon? }] }`
	 * or a bare array of links. The model usually gives just the URLs; the rest comes
	 * from the cards the conversation's `fetch` / `web_search` results returned, and a
	 * URL none of its tool results contained is left out.
	 */
	type Source = {
		url: string;
		host: string;
		title: string;
		site: string;
		description: string | null;
		favicon: string | null;
	};

	type Props = { code: string; isIncomplete: boolean };

	let { code, isIncomplete }: Props = $props();

	const MAX_LINKS = 12;
	const uid = $props.id();

	/**
	 * Drop a trailing " | MDN" / " - GitHub" when it just repeats the site name shown above,
	 * plus a section crumb left in front of it ("X - CSS: Cascading Style Sheets | MDN").
	 */
	function stripSiteSuffix(title: string, site: string, host: string): string {
		const stripped = stripOnce(title, site, host);
		if (stripped === title) return title;
		return /^(.{8,})\s+[–—-]\s+[^–—-]*:[^–—-]*$/.exec(stripped)?.[1].trim() ?? stripped;
	}

	function stripOnce(title: string, site: string, host: string): string {
		const m =
			/^(.{2,})\s+[|·•]\s+([^|·•–—]{2,40})$/.exec(title) ??
			/^(.{8,})\s+[–—-]\s+([^|·•–—]{2,40})$/.exec(title);
		if (!m) return title;
		const tail = m[2].trim().toLowerCase();
		const siteLc = site.toLowerCase();
		const hostLc = host.toLowerCase();
		const repeats =
			siteLc.startsWith(tail) ||
			tail.startsWith(siteLc) ||
			hostLc.includes(tail.replace(/\s+/g, ''));
		return repeats ? m[1].trim() : title;
	}

	// While streaming, one placeholder row per link seen so far, so the message doesn't jump.
	const pendingRows = $derived(
		Math.min(MAX_LINKS, Math.max(1, (code.match(/"url"/g) ?? []).length))
	);

	const rec = (v: unknown): Record<string, unknown> | null =>
		typeof v === 'object' && v !== null && !Array.isArray(v)
			? (v as Record<string, unknown>)
			: null;
	const str = (v: unknown): string | null =>
		typeof v === 'string' && v.trim() ? v.replace(/\s+/g, ' ').trim() : null;

	/** An absolute http(s) URL, or null: anything else (javascript:, data:, relative) is dropped. */
	function webUrl(v: unknown): URL | null {
		const s = str(v);
		if (!s || !URL.canParse(s)) return null;
		const u = new URL(s);
		return u.protocol === 'https:' || u.protocol === 'http:' ? u : null;
	}

	const sources = getContext<{ readonly current: SourceIndex | null } | undefined>('sources');

	/**
	 * A link (or bare URL) with its tool card filled in under what the model wrote.
	 * Null when the conversation's tools returned pages but never this one.
	 */
	function withCard(v: unknown): Record<string, unknown> | null {
		const link = typeof v === 'string' ? { url: v } : rec(v);
		const raw = str(link?.url ?? link?.href);
		if (!link || !raw) return null;
		const index = sources?.current;
		const key = sourceKey(raw);
		if (!index || !key) return link;
		const card = index.cards.get(key);
		// Without any tool results (an answer from memory) there is nothing to check against.
		if (!card && !index.seen.has(key) && index.seen.size > 0) return null;
		if (!card) return link;
		const given = Object.fromEntries(Object.entries(link).filter(([, value]) => str(value)));
		return { ...card, ...given };
	}

	function parseSource(v: unknown): Source | null {
		const l = rec(v);
		const url = webUrl(l?.url ?? l?.href);
		if (!l || !url) return null;
		const host = url.hostname.replace(/^www\./, '');
		const site = str(l.site) ?? str(l.siteName) ?? host;
		const title = str(l.title);
		return {
			url: url.href,
			host,
			title: title
				? stripSiteSuffix(title, site, host)
				: url.pathname.length > 1
					? `${host}${url.pathname}`
					: host,
			site,
			description: str(l.description) ?? str(l.summary),
			// A remote favicon can't be loaded directly (image-url.ts); the server proxies it,
			// but only for sites the user's own tools fetched.
			favicon:
				inlineImageUrl(l.favicon ?? l.icon) ?? `/api/favicon?host=${encodeURIComponent(host)}`
		};
	}

	const data = $derived.by((): { title: string | null; links: Source[]; total: number } | null => {
		if (isIncomplete) return null;
		try {
			const parsed: unknown = JSON.parse(code);
			const root = rec(parsed);
			const list = Array.isArray(parsed) ? parsed : (root?.links ?? root?.sources);
			if (!Array.isArray(list)) return null;
			// eslint-disable-next-line svelte/prefer-svelte-reactivity -- local to this derivation
			const seen = new Set<string>();
			const links: Source[] = [];
			for (const item of list) {
				const source = parseSource(withCard(item));
				if (!source || seen.has(source.url)) continue;
				seen.add(source.url);
				if (links.length < MAX_LINKS) links.push(source);
			}
			return links.length ? { title: str(root?.title), links, total: seen.size } : null;
		} catch {
			return null;
		}
	});

	// Favicons and previews load lazily, without a referrer, and fall back when they fail.
	const failedImages = new SvelteSet<string>();

	/** First letter or digit of the site name (or host), never a symbol or half an emoji. */
	const monogram = (source: Source): string =>
		(source.site.match(/[\p{L}\p{N}]/u) ?? source.host.match(/[\p{L}\p{N}]/u))?.[0] ?? '?';

	/**
	 * Each link with the number the answer cites it by: its result number when
	 * every link came from one web search (the answer's "[1] … [3]" match the
	 * card), else its place in the list.
	 */
	const numbered = $derived.by((): { source: Source; n: number }[] => {
		const links = data?.links ?? [];
		const index = sources?.current;
		const ranks = links.map((l) => {
			const key = sourceKey(l.url);
			return key ? index?.ranks.get(key) : undefined;
		});
		const first = ranks[0];
		const fromOneSearch =
			!!first &&
			ranks.every((r) => r?.search === first.search) &&
			new Set(ranks.map((r) => r?.n)).size === ranks.length;
		const list = links.map((source, i) => ({ source, n: fromOneSearch ? ranks[i]!.n : i + 1 }));
		return fromOneSearch ? list.sort((a, b) => a.n - b.n) : list;
	});

	/** Number, title and site (plus the domain when the site name hides it) for screen readers. */
	const linkLabel = (source: Source, n: number): string =>
		`${n}. ${source.title}, ${source.site}${source.site === source.host ? '' : ` (${source.host})`}`;

	// External links go through the same "Open external link?" confirmation as links in chat.
	let pendingUrl = $state<string | null>(null);

	function intercept(event: MouseEvent, url: string) {
		if (event.type === 'auxclick' && event.button !== 1) return;
		event.preventDefault();
		pendingUrl = url;
	}
</script>

{#snippet favicon(source: Source)}
	<!-- 16px with a hairline ring, so light favicons still read on the card; without one, a neutral monogram. -->
	{#if source.favicon && !failedImages.has(source.favicon)}
		<img
			src={source.favicon}
			alt=""
			class="size-4 shrink-0 rounded-[4px] object-contain ring-1 ring-foreground/15"
			loading="lazy"
			decoding="async"
			referrerpolicy="no-referrer"
			onerror={() => failedImages.add(source.favicon!)}
		/>
	{:else}
		<span
			class="flex size-4 shrink-0 items-center justify-center rounded-[4px] bg-muted text-[9px] leading-none font-semibold text-muted-foreground uppercase ring-1 ring-foreground/15"
			>{monogram(source)}</span
		>
	{/if}
{/snippet}

{#if data || isIncomplete}
	<!--
		A quiet footnote line under the answer, not a card: the inline [1], [2] citations already
		tie claims to sources, so this only names the sites. Page titles are in the tooltip and the
		links' accessible names. On phones the heading sits above the list and each source is a
		pill with a 32px tap target, so wrapped rows line up instead of hanging under the label.
	-->
	<section
		class="mt-4 mb-1 flex flex-col gap-2.5 border-t border-border/50 pt-2.5 text-xs leading-5 text-muted-foreground sm:flex-row sm:items-start sm:gap-3"
		aria-labelledby="{uid}-h"
	>
		<h3
			id="{uid}-h"
			class="shrink-0 font-medium text-foreground/80 max-sm:text-[11px] max-sm:font-semibold max-sm:tracking-wider max-sm:text-muted-foreground max-sm:uppercase"
		>
			{data?.title ?? 'Sources'}
		</h3>
		{#if !data}
			<div class="flex flex-wrap gap-2 sm:gap-x-3 sm:gap-y-1" role="status" aria-busy="true">
				<span class="sr-only">Gathering sources…</span>
				{#each { length: pendingRows }, i (i)}
					<span
						class="flex h-8 items-center gap-1.5 max-sm:rounded-full max-sm:border max-sm:border-border max-sm:bg-muted max-sm:px-3 sm:h-5 dark:max-sm:bg-muted/70"
						aria-hidden="true"
					>
						<span
							class="size-4 animate-pulse rounded-[4px] bg-muted-foreground/15 motion-reduce:animate-none dark:bg-muted-foreground/30"
						></span>
						<span
							class="h-2 {['w-12', 'w-16', 'w-10'][
								i % 3
							]} animate-pulse rounded-full bg-muted-foreground/15 motion-reduce:animate-none sm:w-16 dark:bg-muted-foreground/30"
						></span>
					</span>
				{/each}
			</div>
		{:else}
			<ol class="flex min-w-0 flex-wrap gap-2 sm:gap-x-3 sm:gap-y-1">
				{#each numbered as { source, n }, i (source.url)}
					<li class="max-w-full min-w-0">
						<!-- eslint-disable svelte/no-navigation-without-resolve -- external source URLs -->
						<a
							href={source.url}
							target="_blank"
							rel="noopener noreferrer"
							title="{source.title} — {source.host}"
							aria-label={linkLabel(source, n)}
							aria-describedby={source.description ? `${uid}-d${i}` : undefined}
							class="group/link flex h-8 min-w-0 touch-manipulation items-center gap-1.5 rounded-full border border-border bg-muted px-3 text-[13px] text-foreground/85 transition outline-none hover:text-foreground focus-visible:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-offset-1 focus-visible:ring-offset-background active:scale-[0.97] active:bg-foreground/10 motion-reduce:transition-none sm:-mx-1 sm:h-5 sm:rounded-md sm:border-0 sm:bg-transparent sm:px-1 sm:text-xs sm:text-muted-foreground sm:hover:bg-muted/60 sm:active:scale-100 dark:bg-muted/70 sm:dark:bg-transparent"
							onclick={(e) => intercept(e, source.url)}
							onauxclick={(e) => intercept(e, source.url)}
						>
							<span class="text-muted-foreground tabular-nums" aria-hidden="true">{n}</span>
							{@render favicon(source)}
							<span
								class="max-w-32 truncate decoration-foreground/30 underline-offset-2 group-hover/link:underline sm:max-w-48"
								>{source.site}</span
							>
						</a>
						<!-- eslint-enable svelte/no-navigation-without-resolve -->
						{#if source.description}
							<span id="{uid}-d{i}" class="sr-only">{source.description}</span>
						{/if}
					</li>
				{/each}
				{#if data.links.length < data.total}
					<li
						class="flex h-8 items-center rounded-full border border-dashed border-border px-3 text-[13px] text-muted-foreground sm:h-5 sm:rounded-none sm:border-0 sm:px-0 sm:text-xs sm:text-muted-foreground/70"
					>
						+{data.total - data.links.length} more<span class="sr-only"> sources not shown</span>
					</li>
				{/if}
			</ol>
		{/if}
	</section>
{:else}
	<WidgetCard
		icon={LibraryBigIcon}
		status="error"
		errorLabel="Could not render sources"
		raw={code}
		title={null}
	/>
{/if}

<LinkSafetyModal
	url={pendingUrl ?? ''}
	isOpen={pendingUrl !== null}
	onClose={() => (pendingUrl = null)}
	onConfirm={() => {
		if (pendingUrl) window.open(pendingUrl, '_blank', 'noreferrer');
	}}
/>
