<script lang="ts">
	import { getContext, type Component } from 'svelte';
	import FileIcon from '@lucide/svelte/icons/file';
	import FileTextIcon from '@lucide/svelte/icons/file-text';
	import FileCodeIcon from '@lucide/svelte/icons/file-code';
	import FileImageIcon from '@lucide/svelte/icons/file-image';
	import SheetIcon from '@lucide/svelte/icons/sheet';
	import FileXIcon from '@lucide/svelte/icons/file-x';
	import FileArchiveIcon from '@lucide/svelte/icons/file-archive';
	import DownloadIcon from '@lucide/svelte/icons/download';
	import ExternalLinkIcon from '@lucide/svelte/icons/external-link';
	import { buttonVariants } from '$lib/components/ui/button/index.js';
	import { cn } from '$lib/utils.js';
	import { previewKind } from '$lib/document-preview.js';
	import { paperlessUrls } from '$lib/paperless-document.js';
	import { workspaceFileUrl } from '$lib/workspace-files.js';
	import DocumentPreview from './document-preview.svelte';
	import WidgetCard from './widget-card.svelte';

	type Payload = {
		name: string;
		path: string;
	};

	type Props = {
		code: string;
		isIncomplete: boolean;
	};

	let { code, isIncomplete }: Props = $props();

	// Outside a conversation (the gallery, a share view) there is no workspace to serve from.
	const conversationId = getContext<string | null | undefined>('conversationId');

	const data = $derived.by((): Payload | null => {
		if (isIncomplete) return null;
		try {
			const parsed = JSON.parse(code) as Payload;
			if (typeof parsed !== 'object' || parsed === null) return null;
			if (typeof parsed.name !== 'string' || typeof parsed.path !== 'string') return null;
			return parsed;
		} catch {
			return null;
		}
	});

	const paperless = $derived(data ? paperlessUrls(data.path) : null);
	const url = $derived.by(() => {
		if (!data || !conversationId) return null;
		return paperless?.file ?? workspaceFileUrl(conversationId, data.path);
	});

	const preview = $derived(data ? previewKind(paperless ? data.name : data.path) : null);

	/**
	 * Whether the file is there to download: a HEAD request (the GET route answers it)
	 * before offering the buttons, so a missing file says so instead of a dead download.
	 */
	let availability = $state<{ url: string; ok: boolean } | null>(null);
	const missing = $derived(!!data && (!url || (availability?.url === url && !availability.ok)));
	$effect(() => {
		const target = url;
		if (!target) return;
		const controller = new AbortController();
		fetch(target, { method: 'HEAD', signal: controller.signal })
			.then((res) => (availability = { url: target, ok: res.ok }))
			// A network hiccup isn't proof it's gone: keep the buttons.
			.catch(() => undefined);
		return () => controller.abort();
	});

	/** A document shows a small picture of itself, which opens it. */
	const previewing = $derived(!!preview && !missing);

	const KINDS: [RegExp, Component<{ class?: string }>][] = [
		[/^(png|jpe?g|gif|webp|svg|avif|bmp|ico)$/, FileImageIcon],
		[/^(csv|tsv|xlsx?|ods)$/, SheetIcon],
		[/^(zip|tar|gz|tgz|7z|rar)$/, FileArchiveIcon],
		[
			/^(html?|css|js|ts|jsx|tsx|json|py|sh|svelte|xml|ya?ml|sql|go|rs|java|c|cpp|rb)$/,
			FileCodeIcon
		],
		[/^(md|txt|pdf|docx?|rtf|log)$/, FileTextIcon]
	];

	const ext = $derived(data?.name.match(/\.([a-z0-9]+)$/i)?.[1]?.toLowerCase() ?? '');
	const Icon = $derived(
		missing ? FileXIcon : (KINDS.find(([re]) => re.test(ext))?.[1] ?? FileIcon)
	);
	// Show where the file lives when that adds something beyond its name.
	const subtitle = $derived.by(() => {
		if (!data) return null;
		if (missing && !url) return 'Unavailable here';
		// A Paperless document's link follows.
		if (missing) return paperless ? 'Unavailable' : 'Unavailable · not in this chat’s workspace';
		const kind = ext ? `${ext.toUpperCase()} file` : 'File';
		if (paperless) return kind;
		return data.path !== data.name ? `${kind} · ${data.path}` : kind;
	});

	const action = cn(buttonVariants({ variant: 'ghost', size: 'icon-sm' }));
</script>

{#snippet download()}
	<!-- eslint-disable svelte/no-navigation-without-resolve -->
	<a
		href={url}
		download
		class="{action} text-muted-foreground"
		aria-label="Download {data?.name}"
		title="Download"
	>
		<DownloadIcon class="size-4" aria-hidden="true" />
	</a>
	<!-- eslint-enable svelte/no-navigation-without-resolve -->
{/snippet}

{#snippet dialogActions()}
	{#if paperless}
		<!-- eslint-disable svelte/no-navigation-without-resolve -->
		<a
			href={paperless.page}
			target="_blank"
			rel="noopener noreferrer"
			class="{action} text-muted-foreground"
			aria-label="Open {data?.name} in Paperless"
			title="Open in Paperless"
		>
			<ExternalLinkIcon class="size-4" aria-hidden="true" />
		</a>
		<!-- eslint-enable svelte/no-navigation-without-resolve -->
	{/if}
	{@render download()}
{/snippet}

{#snippet actions()}
	{#if url && !missing}
		<!-- eslint-disable svelte/no-navigation-without-resolve -->
		<a
			href={url}
			target="_blank"
			rel="noopener noreferrer"
			class={action}
			aria-label="Open {data?.name} in a new tab"
			title="Open in new tab"
		>
			<ExternalLinkIcon class="size-4" aria-hidden="true" />
		</a>
		{@render download()}
		<!-- eslint-enable svelte/no-navigation-without-resolve -->
	{:else if missing}
		<!-- A greyed-out Download keeps the state legible: the file is known, just not here. -->
		<button
			type="button"
			class="{action} cursor-not-allowed opacity-50 hover:bg-transparent hover:text-current dark:hover:bg-transparent"
			aria-disabled="true"
			aria-label="Download {data?.name} (unavailable)"
			title="Download unavailable"
		>
			<DownloadIcon class="size-4" aria-hidden="true" />
		</button>
	{/if}
{/snippet}

<!-- A narrow card (files side by side, `@max-3xs`) is a tile: the picture fills it with the name
     below, a click anywhere opens the file, and the buttons wait in the preview. -->
<WidgetCard
	icon={Icon}
	status={data ? 'ready' : isIncomplete ? 'loading' : 'error'}
	loadingLabel="Preparing file…"
	errorLabel="Could not show file"
	raw={code}
	class="@container"
>
	{#if data}
		<div
			class={[
				'group/file relative flex h-full min-w-0 items-center gap-3 @max-3xs:flex-wrap @max-3xs:content-start @max-3xs:gap-y-1.5 @max-3xs:p-2',
				previewing ? 'p-3 pr-4 transition-colors hover:bg-muted/40' : 'px-4 py-3'
			]}
		>
			{#if url && preview && previewing}
				<DocumentPreview
					{url}
					name={data.name}
					kind={preview}
					icon={Icon}
					download={dialogActions}
					picture={paperless?.thumbnail}
				/>
			{:else}
				<div
					class="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground @max-3xs:h-20 @max-3xs:w-full @min-[11rem]:@max-3xs:h-28"
					aria-hidden="true"
				>
					<Icon class="size-4 @max-3xs:size-6" />
				</div>
				{#if url && !missing}
					<!-- eslint-disable svelte/no-navigation-without-resolve -->
					<a
						href={url}
						download
						class="absolute inset-0 hidden rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset @max-3xs:block"
						aria-label="Download {data.name}"
					></a>
					<!-- eslint-enable svelte/no-navigation-without-resolve -->
				{/if}
			{/if}
			<div class="min-w-0 flex-1 @max-3xs:order-last @max-3xs:basis-full">
				<h3
					class="truncate text-sm leading-5 font-semibold @max-3xs:line-clamp-2 @max-3xs:text-xs @max-3xs:leading-4 @max-3xs:wrap-anywhere @max-3xs:whitespace-normal"
					title={data.name}
				>
					{data.name}
				</h3>
				<p
					class="truncate text-xs leading-4 text-muted-foreground @max-3xs:text-[11px]"
					title={subtitle}
				>
					{subtitle}
					{#if paperless && url}
						<!-- Above the card's click area. Short on phones and in tiles. -->
						<!-- eslint-disable svelte/no-navigation-without-resolve -->
						·
						<a
							href={paperless.page}
							target="_blank"
							rel="noopener noreferrer"
							class="relative z-10 underline underline-offset-2 hover:text-foreground"
							aria-label="Open in Paperless"
							title="Open in Paperless"><span class="@max-sm:hidden">Open in</span> Paperless</a
						>
						<!-- eslint-enable svelte/no-navigation-without-resolve -->
					{/if}
				</p>
			</div>
			<!-- Above the preview's click area, which covers the card. -->
			<div
				class="relative z-10 flex shrink-0 items-center gap-1 text-muted-foreground @max-3xs:hidden"
			>
				{@render actions()}
			</div>
		</div>
	{/if}
</WidgetCard>
