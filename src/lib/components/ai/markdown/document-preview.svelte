<script lang="ts">
	import { onMount, type Component, type Snippet } from 'svelte';
	import CopyIcon from '@lucide/svelte/icons/copy';
	import ShareIcon from '@lucide/svelte/icons/share';
	import CodingFileNotice from '$lib/components/app/CodingFileNotice.svelte';
	import CodingMediaView from '$lib/components/app/CodingMediaView.svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import * as Dialog from '$lib/components/ui/dialog/index.js';
	import { fileLanguage } from '$lib/coding-file-links.js';
	import {
		loadPreviewText,
		parseDelimited,
		withoutFrontMatter,
		type PreviewKind,
		type PreviewText
	} from '$lib/document-preview.js';
	import {
		codeFence,
		inertOpenUIFences
	} from '$lib/components/openui/components/layout-text/markdown-source.js';
	import { canShare, copyShareText, preloadShareText, shareText } from '$lib/web-share.js';
	import Markdown from './markdown.svelte';

	/**
	 * A small picture of a document's first page for the File widget; a click opens the document
	 * in a dialog. The click area covers the nearest positioned ancestor (the whole card).
	 */
	let {
		url,
		name,
		kind,
		icon: Icon,
		download,
		picture
	}: {
		url: string;
		name: string;
		kind: PreviewKind;
		/** Shown until the document has loaded, or when it can't be pictured. */
		icon: Component<{ class?: string }>;
		/** The file's download button, for the dialog's header. */
		download?: Snippet;
		/** A ready-made picture of the first page, instead of drawing the document small. */
		picture?: string;
	} = $props();

	const MAX_ROWS = 200;
	const MAX_COLUMNS = 30;
	/** What fits on the thumbnail. */
	const THUMB = { rows: 14, columns: 5, chars: 1500 };

	const media = $derived(kind === 'markdown' || kind === 'table' || kind === 'text' ? null : kind);
	/** The code file viewer's highlighting; plain text has no language. */
	const language = $derived(kind === 'text' ? fileLanguage(name) : null);

	/** Phones show only a PDF's first page in a frame, or nothing: there a click opens it in a tab. */
	let framePdf = $state(false);
	/** The server would write the image's onerror into the page, which the CSP blocks. */
	let mounted = $state(false);
	let shareable = $state(false);
	onMount(() => {
		mounted = true;
		shareable = canShare();
		framePdf = navigator.pdfViewerEnabled !== false && !matchMedia('(pointer: coarse)').matches;
	});

	const cover =
		'absolute inset-0 cursor-pointer rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset';

	let open = $state(false);
	/** The image, video or sound can't be shown by this browser. */
	let mediaFailed = $state<string | null>(null);
	let pictureFailed = $state<string | null>(null);
	let loaded = $state<{ url: string; doc: PreviewText | null } | null>(null);
	const current = $derived(loaded?.url === url ? loaded : null);
	const doc = $derived(current?.doc ?? null);

	$effect(() => {
		const target = url;
		if (media) return;
		const controller = new AbortController();
		loadPreviewText(target, controller.signal).then(
			(text) => (loaded = { url: target, doc: text }),
			() => {
				if (!controller.signal.aborted) loaded = { url: target, doc: null };
			}
		);
		return () => controller.abort();
	});

	const text = $derived.by(() => {
		if (!doc) return '';
		// A widget program in a document stays text: only the reply itself may show widgets.
		return kind === 'markdown' ? inertOpenUIFences(withoutFrontMatter(doc.text)) : doc.text;
	});
	// One row more than shown, to know whether there are more.
	const rows = $derived(kind === 'table' && doc ? parseDelimited(doc.text, MAX_ROWS + 2) : []);
	const header = $derived(rows[0] ?? []);
	const cut = $derived(
		!!doc?.truncated || rows.length > MAX_ROWS + 1 || rows.some((r) => r.length > MAX_COLUMNS)
	);

	/** Only a whole document: part of one would go out without saying so. */
	const sendable = $derived(kind === 'markdown' && !cut && !!text.trim());
	$effect(() => {
		if (open && sendable) preloadShareText();
	});
</script>

{#snippet content(maxRows: number, maxColumns: number, maxChars: number)}
	{#if kind === 'markdown'}
		<Markdown content={text.slice(0, maxChars)} streaming={false} />
	{:else if kind === 'table'}
		<table class="w-full border-collapse text-left text-sm">
			<thead class="sticky top-0 bg-muted">
				<tr>
					{#each header.slice(0, maxColumns) as cell, c (c)}
						<th scope="col" class="px-3 py-2 font-semibold">{cell}</th>
					{/each}
				</tr>
			</thead>
			<tbody>
				{#each rows.slice(1, maxRows + 1) as row, r (r)}
					<tr class="border-t border-border/60">
						{#each header.slice(0, maxColumns) as _, c (c)}
							<td class="max-w-80 px-3 py-1.5 align-top wrap-anywhere whitespace-pre-wrap"
								>{row[c] ?? ''}</td
							>
						{/each}
					</tr>
				{/each}
			</tbody>
		</table>
	{:else}
		<pre class="font-mono text-xs leading-relaxed wrap-anywhere whitespace-pre-wrap">{text.slice(
				0,
				maxChars
			)}</pre>
	{/if}
{/snippet}

<!-- The page itself, drawn at a readable width and scaled down. -->
<div
	class="relative h-24 w-19 shrink-0 overflow-hidden rounded-md border border-border/60 bg-background shadow-xs transition-shadow group-hover/file:shadow-md @max-3xs:h-20 @max-3xs:w-full @min-[11rem]:@max-3xs:h-28"
	aria-hidden="true"
	inert
	data-document-thumbnail={kind}
>
	<div class="absolute inset-0 flex items-center justify-center text-muted-foreground">
		{#if !text.trim()}<Icon class="size-5 @max-3xs:size-6" />{/if}
	</div>
	{#if picture && pictureFailed !== picture}
		{#if mounted}
			<img
				src={picture}
				alt=""
				loading="lazy"
				class="absolute inset-0 size-full bg-background object-cover object-top"
				onerror={() => (pictureFailed = picture)}
			/>
		{/if}
	{:else if kind === 'pdf' && framePdf}
		<iframe
			src="{url}#toolbar=0&navpanes=0&scrollbar=0&view=FitH"
			title="First page of {name}"
			loading="lazy"
			tabindex="-1"
			class="absolute top-0 left-0 h-[800%] w-[800%] origin-top-left scale-[0.125] border-0"
		></iframe>
	{:else if kind === 'image' && mounted && mediaFailed !== url}
		<img
			src={url}
			alt=""
			loading="lazy"
			class="absolute inset-0 size-full bg-background object-cover"
			onerror={() => (mediaFailed = url)}
		/>
	{:else if text.trim()}
		<div
			class="absolute top-0 left-0 h-[400%] w-[400%] origin-top-left scale-25 overflow-hidden @min-[11rem]:@max-3xs:h-[250%] @min-[11rem]:@max-3xs:w-[250%] @min-[11rem]:@max-3xs:scale-40 {kind ===
			'table'
				? ''
				: 'p-5'}"
		>
			{@render content(THUMB.rows, THUMB.columns, THUMB.chars)}
		</div>
	{/if}
</div>

{#if kind === 'pdf' && mounted && !framePdf}
	<!-- eslint-disable svelte/no-navigation-without-resolve -->
	<a
		href={url}
		target="_blank"
		rel="noopener noreferrer"
		class={cover}
		aria-label="Open {name} in a new tab"
	></a>
	<!-- eslint-enable svelte/no-navigation-without-resolve -->
{:else}
	<button
		type="button"
		class={cover}
		aria-haspopup="dialog"
		aria-label="Preview {name}"
		onclick={() => (open = true)}
	></button>
{/if}
<Dialog.Root bind:open>
	<Dialog.Content
		class="flex max-h-[calc(100dvh-2rem)] max-w-[calc(100vw-2rem)] flex-col gap-3 p-4 sm:max-w-4xl {kind ===
			'pdf' && framePdf
			? 'h-[calc(100dvh-2rem)]'
			: ''}"
	>
		<Dialog.Header class="min-w-0 pr-12">
			<div class="flex min-w-0 items-center gap-1">
				<Dialog.Title class="min-w-0 flex-1 truncate leading-8" title={name}>{name}</Dialog.Title>
				{#if sendable}
					<Button
						variant="ghost"
						size="icon-sm"
						class="text-muted-foreground"
						title="Copy text for a messenger"
						aria-label="Copy the document's text"
						onclick={() => void copyShareText(text)}
					>
						<CopyIcon />
					</Button>
					{#if shareable}
						<Button
							variant="ghost"
							size="icon-sm"
							class="text-muted-foreground"
							title="Share"
							aria-label="Share the document's text"
							onclick={() => void shareText({ text })}
						>
							<ShareIcon />
						</Button>
					{/if}
				{/if}
				{@render download?.()}
			</div>
			<Dialog.Description class={cut ? 'text-xs' : 'sr-only'}
				>{cut
					? 'Shows only part of the file. Download it to see all of it.'
					: 'Document preview'}</Dialog.Description
			>
		</Dialog.Header>
		{#if media && mediaFailed !== url}
			<div
				class="min-h-0 overflow-auto rounded-xl border border-border/60 {kind === 'pdf'
					? 'flex-1'
					: ''}"
			>
				<CodingMediaView
					kind={media}
					{framePdf}
					{name}
					src={kind === 'pdf' ? `${url}#navpanes=0&view=FitH` : url}
					downloadUrl={url}
					size={null}
					onfail={() => (mediaFailed = url)}
				/>
			</div>
		{:else if text.trim()}
			<!-- It scrolls, so it takes focus for the arrow keys. -->
			<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
			<div
				class="min-h-0 overflow-auto rounded-xl border border-border/60 outline-none focus-visible:ring-2 focus-visible:ring-ring/50 {kind ===
				'table'
					? ''
					: 'px-5 py-4'}"
				role="region"
				aria-label="Preview of {name}"
				tabindex="0"
			>
				{#if language}
					<Markdown content={codeFence(text, language)} streaming={false} />
				{:else}
					{@render content(MAX_ROWS, MAX_COLUMNS, Infinity)}
				{/if}
			</div>
		{:else if !media && !current}
			<p class="py-8 text-center text-muted-foreground" role="status">Loading…</p>
		{:else}
			<CodingFileNotice
				title={doc ? 'This file is empty' : "This file can't be shown"}
				detail={doc
					? 'There is nothing in it to show.'
					: 'It may be damaged or in an unsupported format. You can still download it.'}
			/>
		{/if}
	</Dialog.Content>
</Dialog.Root>
