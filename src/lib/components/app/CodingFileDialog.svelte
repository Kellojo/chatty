<script lang="ts">
	import { getContext, tick, untrack } from 'svelte';
	import { mode } from 'mode-watcher';
	import { toast } from 'svelte-sonner';
	import * as Dialog from '$lib/components/ui/dialog/index.js';
	import { Button } from '$lib/components/ui/button/index.js';
	import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
	import CopyIcon from '@lucide/svelte/icons/copy';
	import FileCodeIcon from '@lucide/svelte/icons/file-code';
	import LoaderCircleIcon from '@lucide/svelte/icons/loader-circle';
	import RotateCwIcon from '@lucide/svelte/icons/rotate-cw';
	import ExternalLinkIcon from '@lucide/svelte/icons/external-link';
	import MoonIcon from '@lucide/svelte/icons/moon';
	import SunIcon from '@lucide/svelte/icons/sun';
	import DownloadIcon from '@lucide/svelte/icons/download';
	import FileIcon from '@lucide/svelte/icons/file';
	import FileTextIcon from '@lucide/svelte/icons/file-text';
	import { declaresColorScheme } from '$lib/html-render.js';
	import {
		CODING_FILES_CONTEXT,
		codingFileRawUrl,
		fileLanguage,
		fileMediaKind,
		filePreviewKind,
		splitFilePath,
		type CodingFilesViewer,
		type CodingFileContents,
		type CodingFileRef
	} from '$lib/coding-file-links.js';
	import { resolve } from '$app/paths';
	import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
	import ChevronUpIcon from '@lucide/svelte/icons/chevron-up';
	import {
		inlineDiff,
		newLineNumbers,
		findDiffFile,
		type CodingDiffFile
	} from '$lib/coding-diff.js';
	import { formatBytes, formatCount } from '$lib/formats.js';
	import { streamdownHighlighter } from '$lib/components/ai/markdown/code-highlight.js';
	import Markdown from '$lib/components/ai/markdown/markdown.svelte';
	import CodingFileNotice from './CodingFileNotice.svelte';
	import CodingMediaView from './CodingMediaView.svelte';
	import CodingDiffLines from './CodingDiffLines.svelte';
	import { taskDiff } from './coding-task-diff.js';

	/** A file the coding agent linked to, read from its machine, with its changes in this task. */
	let {
		conversationId,
		file: ref,
		open = $bindable(false)
	}: { conversationId: string; file: CodingFileRef | null; open?: boolean } = $props();

	/** Files longer than this aren't syntax highlighted (tokenizing them stalls the page). */
	const HIGHLIGHT_MAX_CHARS = 200_000;
	const HIGHLIGHT_MAX_LINES = 5_000;
	/**
	 * A one-line code block, rendered hidden only to create Streamdown's highlighter:
	 * its code block registers it on `window.STREAMDOWN_HIGHLIGHTER` (streamdown-svelte 3.x,
	 * see `streamdownHighlighter` in code-highlight.ts). If that ever stops, files show as plain text.
	 */
	const BOOT_BLOCK = '```text\n.\n```';

	type Token = { content: string; color?: string };

	let file = $state<CodingFileContents | null>(null);
	let diffFile = $state<CodingDiffFile | null>(null);
	let loading = $state(false);
	let loadError = $state<string | null>(null);
	/** The token can't read files: pairing the environment again fixes it. */
	let needsRepair = $state(false);
	let view = $state<'preview' | 'file' | 'changes'>('file');
	/** Bumped on each load, so Refresh reloads the preview frame too. */
	let previewNonce = $state(0);
	/** The HTML preview's background, when the user switched it from the app's theme. */
	let schemeOverride = $state<'light' | 'dark' | null>(null);
	/** The preview frame that finished loading (see `frameKey`), to show a spinner until then. */
	let loadedFrame = $state<string | null>(null);
	let tokens = $state<Token[][] | null>(null);
	let scroller = $state<HTMLElement | null>(null);
	let bootHighlighter = $state(false);
	let loadSeq = 0;
	/** The chat's viewer, for jumping to the task's whole diff when this file is gone. */
	const codingFiles = getContext<CodingFilesViewer | undefined>(CODING_FILES_CONTEXT);
	let loadAbort: AbortController | null = null;
	/** The File/Changes switch: the selected side stands out in both themes. */
	const SELECTED = 'text-foreground ring-1 ring-border';
	const UNSELECTED = 'text-muted-foreground';

	const name = $derived(ref ? splitFilePath(ref.path).name : '');
	/** `name` split before its extension (`.html`); dotfiles have none. */
	const nameExtAt = $derived(name.lastIndexOf('.') > 0 ? name.lastIndexOf('.') : name.length);
	const nameStem = $derived(name.slice(0, nameExtAt));
	const nameExt = $derived(name.slice(nameExtAt));
	/** HTML and Markdown files can also be shown rendered. */
	const previewKind = $derived(filePreviewKind(name));
	/** Videos, images, audio and PDFs are loaded by the browser itself, not read as text. */
	const mediaKind = $derived(fileMediaKind(name));
	const rawUrl = $derived(ref ? codingFileRawUrl(conversationId, ref.path) : '');
	const downloadUrl = $derived(
		ref ? codingFileRawUrl(conversationId, ref.path, { download: true }) : ''
	);
	/** The media file was found, so its player can load it. */
	let mediaReady = $state(false);
	/** The media file is there, but this browser can't show it. */
	let unplayable = $state(false);
	/** Size of a media or binary file in bytes, once known. */
	let rawSize = $state<number | null>(null);
	/**
	 * A PDF scrolls in a frame at full height. Phones show only its first page in one, or
	 * nothing, so there it's opened in its own tab instead.
	 */
	const pdfFrame = $derived(
		mediaKind === 'pdf' &&
			navigator.pdfViewerEnabled !== false &&
			!matchMedia('(pointer: coarse)').matches
	);
	/**
	 * The background pages without their own get: agents often write pages for a
	 * dark host, which are unreadable on a light one, so it can be switched.
	 */
	const previewScheme = $derived(schemeOverride ?? (mode.current === 'light' ? 'light' : 'dark'));
	/** The HTML file as a sandboxed page (see the route), for the preview frame and a new tab. */
	const htmlUrl = $derived(
		ref && previewKind === 'html'
			? `/api/coding/tasks/${encodeURIComponent(conversationId)}/file/html?${new URLSearchParams({ path: ref.path, scheme: previewScheme })}`
			: null
	);
	const frameKey = $derived(`${previewNonce}|${htmlUrl}`);
	const dir = $derived(file?.absolutePath ? splitFilePath(file.absolutePath).dir : '');
	const lines = $derived(file?.exists ? file.contents.replace(/\r?\n$/, '').split(/\r?\n/) : []);
	/** The task's changes laid over the file: added lines, and removed ones in place. */
	const inline = $derived(diffFile ? inlineDiff(diffFile) : null);
	const added = $derived(inline?.added ?? new Set<number>());
	const removedBefore = $derived(inline?.removedBefore ?? new Map<number, string[]>());
	const changeStarts = $derived(inline?.changeStarts ?? []);
	/** The change last jumped to (-1: none yet). */
	let changeIndex = $state(-1);
	/** The task's diff was read, so a file missing from it really has no changes. */
	let diffLoaded = $state(false);
	const target = $derived.by(() => {
		const start = ref?.line ?? null;
		if (!start) return null;
		return { start, end: Math.max(start, ref?.endLine ?? start) };
	});
	const lineLabel = $derived(
		target
			? target.end > target.start
				? `Lines ${target.start}–${target.end}`
				: `Line ${target.start}`
			: null
	);
	/** T3 refuses most binary files; this catches the ones it reads as text. */
	const binary = $derived(!!file?.exists && (!!file.binary || file.contents.includes('\0')));
	const pastEnd = $derived(!!target && !!file?.exists && !binary && target.start > lines.length);
	const canPreview = $derived(!!previewKind && !!file?.exists && !binary);
	/** The page picks its own colors, so the background switch wouldn't change it. */
	const schemeLocked = $derived(
		previewKind === 'html' && !!file?.exists && declaresColorScheme(file.contents)
	);
	/** A deleted file's short diff fits without the full-height dialog. */
	const SHORT_DIFF_LINES = 30;
	/** Nothing (or little) to scroll through: the dialog shrinks to its content. */
	const compact = $derived(
		!!loadError ||
			(!!mediaKind && (!pdfFrame || unplayable || rawSize === 0)) ||
			(!!file && !diffFile && (!file.exists || binary)) ||
			(!!file && !file.exists && !!diffFile && diffFile.lines.length <= SHORT_DIFF_LINES)
	);
	/** On a phone held sideways the file gets the space of the margins and the path. */
	const SHORT_SCREEN =
		'short:max-h-[calc(100dvh-1rem)] short:gap-1 short:p-2 short:[&>[data-slot=dialog-close]]:top-2 short:[&>[data-slot=dialog-close]]:right-2';
	/** Text to scroll with the keyboard, rather than media or a short message. */
	const scrolls = $derived(!mediaKind && !loadError && !(binary && view !== 'changes'));
	/** The dialog is only as wide as what it shows: a picture, or a short message. */
	const fitContent = $derived((!!mediaKind && !pdfFrame) || (binary && !diffFile));
	/** The linked line, if the diff shows it (it's marked there too). */
	const linkedInDiff = $derived(
		!!target && !!diffFile && newLineNumbers(diffFile.lines).includes(target.start)
	);
	const showLegend = $derived(
		view === 'changes'
			? linkedInDiff
			: view === 'file' &&
					!!file?.exists &&
					!binary &&
					(added.size > 0 || removedBefore.size > 0 || (!!target && !pastEnd))
	);
	const noTaskChanges = $derived(
		diffLoaded && !diffFile && !!file?.exists && !binary && view === 'file'
	);
	const canStepChanges = $derived(
		view === 'file' && !!file?.exists && !binary && changeStarts.length > 1
	);
	/** Width of the line-number gutter, in characters. */
	const gutter = $derived(String(Math.max(lines.length, 1)).length);

	/** `fresh`: read the task's diff again too (Refresh), instead of a recent copy. */
	async function load(fresh = false) {
		if (!ref) return;
		const seq = ++loadSeq;
		loadAbort?.abort();
		const abort = (loadAbort = new AbortController());
		const path = ref.path;
		loading = true;
		loadError = null;
		needsRepair = false;
		unplayable = false;
		tokens = null;
		rawSize = null;
		if (mediaKind) {
			mediaReady = false;
			// Runs inside the effect that opens the file, which must not depend on it.
			untrack(() => previewNonce++);
			// Media elements and frames don't say why they couldn't load a file, so look first.
			const found = await checkRaw(seq);
			if (seq === loadSeq) {
				mediaReady = found;
				loading = false;
			}
			return;
		}
		const base = `/api/coding/tasks/${encodeURIComponent(conversationId)}`;
		// The diff only marks changed lines, so a failure there doesn't fail the viewer.
		const diffRequest = taskDiff(conversationId, fresh);
		try {
			const res = await fetch(`${base}/file?path=${encodeURIComponent(path)}`, {
				signal: abort.signal
			});
			const data = (await res.json().catch(() => null)) as
				(CodingFileContents & { message?: string }) | null;
			if (!res.ok || !data) {
				if (seq === loadSeq) needsRepair = res.status === 403;
				throw new Error(data?.message ?? 'Could not open the file');
			}
			const diff = await diffRequest;
			diffLoaded = diff !== null;
			if (seq !== loadSeq) return;
			file = data;
			previewNonce++;
			loadedFrame = null;
			diffFile = diff && data.workspacePath ? findDiffFile(diff, data.workspacePath) : null;
			if (!data.exists && diffFile) view = 'changes';
			if (data.binary) await checkRaw(seq);
			void highlight(data, seq);
			await revealTarget();
		} catch (e) {
			if (seq !== loadSeq) return;
			file = null;
			diffFile = null;
			loadError = e instanceof Error ? e.message : 'Could not open the file';
		} finally {
			if (seq === loadSeq) loading = false;
		}
	}

	/** Asks for the file's first byte, to learn its size or why it can't be loaded. */
	async function checkRaw(seq: number): Promise<boolean> {
		let problem: string | null = null;
		let status = 0;
		let size: number | null = null;
		try {
			const res = await fetch(rawUrl, {
				headers: { range: 'bytes=0-0' },
				signal: loadAbort?.signal
			});
			status = res.status;
			// 416: the file is there, but empty.
			if (res.ok || status === 416) {
				const total = res.headers.get('content-range')?.split('/')[1];
				const length = total ?? (status === 200 ? res.headers.get('content-length') : null);
				size = length && /^\d+$/.test(length) ? Number(length) : null;
				await res.body?.cancel();
			} else {
				const data = (await res.json().catch(() => null)) as { message?: string } | null;
				problem = data?.message ?? 'Could not open the file';
			}
		} catch {
			problem = 'Could not reach Chatty. Check your connection and try again.';
		}
		if (seq !== loadSeq) return false;
		needsRepair = status === 403;
		loadError = problem;
		rawSize = size;
		return problem === null;
	}

	async function mediaFailed(interrupted: boolean) {
		const seq = loadSeq;
		if (!(await checkRaw(seq)) || seq !== loadSeq) return;
		if (interrupted) loadError = 'The connection to the coding machine was interrupted.';
		else unplayable = true;
		// The player that had the focus is gone.
		await tick();
		scroller?.focus({ preventScroll: true });
	}

	/**
	 * Streamdown's shared highlighter (with the app's themes), which its first
	 * code block creates. With none on the page yet, a hidden one creates it.
	 */
	async function sharedHighlighter() {
		if (!streamdownHighlighter()) {
			bootHighlighter = true;
			await tick();
		}
		return streamdownHighlighter();
	}

	/** Colours the code like the chat's code blocks; plain text if that isn't possible. */
	async function highlight(data: CodingFileContents, seq: number) {
		const language = fileLanguage(name);
		if (!language || !data.exists || data.contents.length > HIGHLIGHT_MAX_CHARS) return;
		if (lines.length > HIGHLIGHT_MAX_LINES) return;
		const highlighter = await sharedHighlighter();
		if (!highlighter || seq !== loadSeq) return;
		const theme = mode.current === 'dark' ? 'github-dark-default' : 'github-light-default';
		try {
			if (!highlighter.isReady(theme, language)) await highlighter.load(theme, language);
			const result = highlighter.highlightCode(
				data.contents.replace(/\r?\n$/, ''),
				language,
				theme
			);
			if (seq === loadSeq && result.length === lines.length) tokens = result as Token[][];
		} catch {
			// Unknown language or theme: plain text is fine.
		}
	}

	/** Scrolls to a change in the file: its removed lines if it starts with some, else its first line. */
	async function goToChange(index: number) {
		if (!scroller || changeStarts.length === 0) return;
		changeIndex = (index + changeStarts.length) % changeStarts.length;
		await tick();
		const line = changeStarts[changeIndex];
		const row =
			scroller.querySelector(`[data-removed-before="${line}"]`) ??
			scroller.querySelector(`[data-line="${line}"]`);
		row?.scrollIntoView({ block: 'center' });
	}

	/**
	 * Scrolls to the linked line: in the file, or the nearest change at or after
	 * it in the diff. Without one, the file opens at its first change.
	 */
	async function revealTarget() {
		if (!scroller || view === 'preview') return;
		if (!target) {
			if (view === 'file' && changeStarts.length > 0) await goToChange(0);
			return;
		}
		await tick();
		if (view === 'file') {
			// Past the end (the file changed since the link): show its end.
			const line = Math.min(target.start, lines.length);
			scroller.querySelector(`[data-line="${line}"]`)?.scrollIntoView({ block: 'center' });
			return;
		}
		const rows = [...scroller.querySelectorAll<HTMLElement>('[data-new-line]')];
		const row = rows.find((r) => Number(r.dataset.newLine) >= target.start) ?? rows.at(-1);
		row?.scrollIntoView({ block: 'center' });
	}

	async function copyPath() {
		try {
			await navigator.clipboard.writeText(file?.absolutePath ?? ref?.path ?? '');
			toast.success('Path copied');
		} catch {
			toast.error('Failed to copy');
		}
	}

	$effect(() => {
		if (!open || !ref) return;
		// Reopening or following another link starts at the file itself: rendered,
		// unless the link points at a line.
		view = previewKind && !ref.line ? 'preview' : 'file';
		schemeOverride = null;
		mediaReady = false;
		file = null;
		diffFile = null;
		changeIndex = -1;
		diffLoaded = false;
		void load();
	});

	// Theme switches re-colour the open file (`load` colours it the first time).
	let lastMode = mode.current;
	$effect(() => {
		const current = mode.current;
		if (current === lastMode) return;
		lastMode = current;
		untrack(() => {
			if (file) void highlight(file, loadSeq);
		});
	});

	type LineState = 'both' | 'target' | 'added' | 'plain';
	const inTarget = (n: number) => !!target && n >= target.start && n <= target.end;
	function lineState(n: number): LineState {
		if (inTarget(n)) return added.has(n) ? 'both' : 'target';
		return added.has(n) ? 'added' : 'plain';
	}
	const TARGET_GUTTER =
		'border-amber-500 bg-[color-mix(in_oklab,var(--color-amber-400)_24%,var(--background))] font-semibold text-foreground';
	const ROW_CLASS: Record<LineState, string> = {
		both: 'bg-amber-400/25 shadow-[inset_3px_0_0_var(--success)]',
		target: 'bg-amber-400/25',
		added: 'bg-success/10',
		plain: ''
	};
	const GUTTER_CLASS: Record<LineState, string> = {
		both: TARGET_GUTTER,
		target: TARGET_GUTTER,
		added: 'border-success bg-[color-mix(in_oklab,var(--success)_10%,var(--background))]',
		plain: 'bg-background'
	};
	/** Read by screen readers for the lines that stand out (line numbers are hidden from them). */
	const LINE_NOTE: Record<LineState, string> = {
		both: 'linked line, changed by this task',
		target: 'linked line',
		added: 'changed by this task',
		plain: ''
	};
</script>

<!-- Lines the task removed, shown where they were (before current line `before`). -->
{#snippet removed(before: number)}{#each removedBefore.get(before) ?? [] as text, r (r)}<div
			data-removed-before={r === 0 ? before : undefined}
			class="flex bg-destructive/10 [contain-intrinsic-size:auto_1.25rem] [content-visibility:auto]"
		>
			<span
				class="sticky left-0 w-(--gutter) shrink-0 border-r border-destructive bg-[color-mix(in_oklab,var(--destructive)_10%,var(--background))] pr-2 text-right text-destructive select-none"
				><span aria-hidden="true">−</span><span class="sr-only">Removed line</span></span
			><span class="pr-4 pl-3 text-foreground/70">{text}</span>
		</div>{/each}{/snippet}

{#snippet downloadButton()}
	<Button variant="outline" size="sm" href={downloadUrl} download={name}>
		<DownloadIcon /> Download{rawSize === null ? '' : ` (${formatBytes(rawSize)})`}
	</Button>
{/snippet}

<Dialog.Root bind:open>
	<Dialog.Content
		class="flex {compact
			? 'h-auto'
			: 'h-[calc(100dvh-2rem)] short:h-[calc(100dvh-1rem)]'} {SHORT_SCREEN} w-full max-w-[calc(100vw-2rem)] flex-col gap-3 p-4 {fitContent
			? 'max-h-[calc(100dvh-2rem)] sm:w-max sm:max-w-[min(64rem,calc(100vw-2rem))] sm:min-w-[32rem]'
			: 'max-h-[60rem] sm:max-w-5xl'}"
		onkeydown={(event) => {
			// n / p step through the changes, like in a code review.
			if (!canStepChanges || event.metaKey || event.ctrlKey || event.altKey) return;
			if ((event.target as HTMLElement).closest('input, textarea, [contenteditable]')) return;
			if (event.key === 'n' || event.key === 'p') {
				event.preventDefault();
				void goToChange(
					event.key === 'n' ? changeIndex + 1 : changeIndex <= 0 ? -1 : changeIndex - 1
				);
			}
		}}
		onOpenAutoFocus={(event) => {
			// Start on the code (arrow keys scroll it), not on the first header button.
			event.preventDefault();
			scroller?.focus({ preventScroll: true });
		}}
	>
		<!-- Around media the dialog is as wide as the picture, whatever the length of the path. -->
		<!-- On phones the buttons sit next to the path, so the name gets the whole first row. -->
		<Dialog.Header
			class="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1 sm:pr-10 pointer-coarse:sm:pr-12 {fitContent
				? 'sm:w-0 sm:min-w-full'
				: ''}"
		>
			<Dialog.Title
				class="flex min-h-8 min-w-0 items-center gap-2 max-sm:col-span-2 max-sm:pr-12 pointer-coarse:min-h-10"
			>
				{#if mediaKind || binary}
					<FileIcon class="size-4 shrink-0" />
				{:else if previewKind === 'markdown'}
					<FileTextIcon class="size-4 shrink-0" />
				{:else}
					<FileCodeIcon class="size-4 shrink-0" />
				{/if}
				<!-- Long names lose the middle of the stem, so the extension stays visible. -->
				<span class="flex min-w-0 font-mono text-sm" title={file?.absolutePath ?? ref?.path}
					><span class="truncate">{nameStem}</span><span class="shrink-0">{nameExt}</span></span
				>
				{#if file && !file.exists}
					<span
						class="shrink-0 rounded bg-destructive/10 px-1.5 py-0.5 text-xs font-medium text-destructive"
						>Deleted</span
					>
				{/if}
				{#if lineLabel && view === 'file'}
					<span
						class="shrink-0 rounded bg-muted px-1.5 py-0.5 text-xs font-medium text-foreground/80"
						>{lineLabel}</span
					>
				{/if}
			</Dialog.Title>
			<div class="flex shrink-0 items-center max-sm:order-1">
				{#if (htmlUrl && canPreview) || (pdfFrame && mediaReady && !loadError)}
					<Button
						variant="ghost"
						size="icon-sm"
						class="text-muted-foreground"
						href={htmlUrl ?? rawUrl}
						target="_blank"
						rel="noopener noreferrer"
						title="Open full screen in a new tab"
						aria-label="Open full screen in a new tab"
					>
						<ExternalLinkIcon />
					</Button>
				{/if}
				{#if mediaReady && !loadError && !unplayable && (mediaKind !== 'pdf' || pdfFrame)}
					<Button
						variant="ghost"
						size="icon-sm"
						class="text-muted-foreground"
						href={downloadUrl}
						download={name}
						title="Download"
						aria-label="Download the file"
					>
						<DownloadIcon />
					</Button>
				{/if}
				<Button
					variant="ghost"
					size="icon-sm"
					class="text-muted-foreground"
					title="Copy path"
					aria-label="Copy the file's path"
					onclick={() => void copyPath()}
				>
					<CopyIcon />
				</Button>
				<Button
					variant="ghost"
					size="icon-sm"
					class="text-muted-foreground"
					title="Refresh"
					aria-label="Reload the file"
					disabled={loading || !!loadError}
					onclick={() => void load(true)}
				>
					<RotateCwIcon class={loading ? 'animate-spin' : ''} />
				</Button>
			</div>
			<!-- Cut from the start, so the folders nearest the file stay visible. -->
			<Dialog.Description
				class="truncate text-left font-mono text-xs [direction:rtl] sm:col-span-2 short:sr-only"
				title={file?.absolutePath ?? ref?.path}
			>
				<bdi>{dir || (ref ? splitFilePath(ref.path).dir : '') || 'File on the coding machine'}</bdi>
			</Dialog.Description>
		</Dialog.Header>

		{#if diffFile || canPreview || showLegend || canStepChanges || noTaskChanges}
			<div class="flex min-h-8 flex-wrap items-center gap-x-3 gap-y-1">
				{#if diffFile || canPreview}
					<div class="flex gap-1" role="group" aria-label="Show">
						{#if canPreview}
							<Button
								variant={view === 'preview' ? 'secondary' : 'ghost'}
								class={view === 'preview' ? SELECTED : UNSELECTED}
								size="sm"
								aria-pressed={view === 'preview'}
								onclick={() => (view = 'preview')}
							>
								Preview
							</Button>
						{/if}
						<Button
							variant={view === 'file' ? 'secondary' : 'ghost'}
							class={view === 'file' ? SELECTED : UNSELECTED}
							size="sm"
							aria-pressed={view === 'file'}
							disabled={!file?.exists}
							title={file?.exists ? undefined : 'The file no longer exists'}
							onclick={() => {
								view = 'file';
								void revealTarget();
							}}
						>
							{canPreview ? 'Source' : 'File'}
						</Button>
						{#if diffFile}
							<Button
								variant={view === 'changes' ? 'secondary' : 'ghost'}
								class={view === 'changes' ? SELECTED : UNSELECTED}
								size="sm"
								aria-pressed={view === 'changes'}
								onclick={() => {
									view = 'changes';
									void revealTarget();
								}}
							>
								Changes
								<span class="font-mono text-xs tabular-nums">
									<span class="text-success-foreground">+{formatCount(diffFile.additions)}</span>
									<span class="text-destructive">−{formatCount(diffFile.deletions)}</span>
								</span>
							</Button>
						{/if}
					</div>
				{/if}
				{#if view === 'preview' && htmlUrl && canPreview && !schemeLocked}
					{@const dark = previewScheme === 'dark'}
					<!-- Pages written for a dark host are unreadable on a light one, and the other way round. -->
					<div class="ml-auto flex items-center gap-2">
						<span id="preview-scheme-note" class="text-xs text-muted-foreground max-sm:hidden">
							Hard to read? The page sets no background.
						</span>
						<Button
							variant="outline"
							size="sm"
							aria-label={dark ? 'View on light background' : 'View on dark background'}
							aria-describedby="preview-scheme-note"
							title="Hard to read? The page sets no background."
							onclick={() => (schemeOverride = dark ? 'light' : 'dark')}
						>
							{#if dark}<SunIcon />{:else}<MoonIcon />{/if}
							{dark ? 'View on light' : 'View on dark'}
						</Button>
						<span class="sr-only" aria-live="polite"
							>{schemeOverride ? `Showing the page on a ${previewScheme} background` : ''}</span
						>
					</div>
				{/if}
				{#if showLegend}
					<p class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
						{#if target && (view === 'changes' || !pastEnd)}
							<span class="flex items-center gap-1.5"
								><span
									class="inline-block size-2.5 rounded-sm border border-amber-500 bg-amber-400/25"
									aria-hidden="true"
								></span>Linked {target.end > target.start ? 'lines' : 'line'}</span
							>
						{/if}
						{#if removedBefore.size > 0 && view === 'file'}
							<span class="flex items-center gap-1.5"
								><span
									class="inline-block size-2.5 rounded-sm border border-destructive bg-destructive/10"
									aria-hidden="true"
								></span>Removed</span
							>
						{/if}
						{#if added.size > 0 && view === 'file'}
							<span class="flex items-center gap-1.5"
								><span
									class="inline-block size-2.5 rounded-sm border border-success bg-success/10"
									aria-hidden="true"
								></span>Added or changed</span
							>
						{/if}
					</p>
				{/if}
				{#if noTaskChanges}
					<p class="text-xs text-muted-foreground">
						{ref?.fromCheckpoint
							? 'Changed in this checkpoint, but not in the task’s current diff (it may have been committed or reverted since).'
							: 'Not in the task’s current diff.'}
					</p>
				{/if}
				{#if view === 'file' && !!file?.exists && !binary && changeStarts.length === 1}
					<p class="ml-auto text-xs text-muted-foreground">1 change</p>
				{/if}
				{#if canStepChanges}
					<div class="ml-auto flex items-center gap-1 text-xs text-muted-foreground">
						<kbd
							class="mr-1 rounded border bg-muted px-1 font-sans text-[10px] text-muted-foreground max-sm:hidden"
							title="Press N or P to step through the changes">N / P</kbd
						>
						<span class="tabular-nums" aria-live="polite">
							{changeIndex >= 0
								? `Change ${changeIndex + 1} of ${changeStarts.length}`
								: `${changeStarts.length} ${changeStarts.length === 1 ? 'change' : 'changes'}`}
						</span>
						<Button
							variant="ghost"
							size="icon-sm"
							title="Previous change (P)"
							aria-keyshortcuts="p"
							aria-label="Previous change"
							onclick={() => void goToChange(changeIndex <= 0 ? -1 : changeIndex - 1)}
						>
							<ChevronUpIcon />
						</Button>
						<Button
							variant="ghost"
							size="icon-sm"
							title="Next change (N)"
							aria-keyshortcuts="n"
							aria-label="Next change"
							onclick={() => void goToChange(changeIndex + 1)}
						>
							<ChevronDownIcon />
						</Button>
					</div>
				{/if}
			</div>
		{/if}

		<!-- svelte-ignore a11y_no_noninteractive_tabindex (focusable so the keyboard can scroll the code) -->
		<div
			bind:this={scroller}
			tabindex={scrolls ? 0 : -1}
			role="region"
			aria-label={view === 'changes' ? `Changes to ${name}` : `Contents of ${name}`}
			class="min-h-0 flex-1 overflow-auto rounded-md border outline-none {scrolls
				? 'focus-visible:ring-1 focus-visible:ring-ring/60'
				: ''}"
		>
			{#if loading && !file && !mediaReady}
				<div
					class="flex h-full {mediaKind
						? 'min-h-64'
						: ''} items-center justify-center gap-2 text-sm text-muted-foreground"
				>
					<LoaderCircleIcon class="size-4 animate-spin" /> Opening file…
				</div>
			{:else if loadError}
				<CodingFileNotice
					error
					icon={CircleAlertIcon}
					title="Couldn't open this file"
					detail={loadError}
				>
					{#snippet actions()}
						{#if needsRepair}
							<Button size="sm" href={resolve('settings/environments')}>
								Open coding environments
							</Button>
						{/if}
						<Button variant="outline" size="sm" onclick={() => void load(true)}>Try again</Button>
					{/snippet}
				</CodingFileNotice>
			{:else if mediaKind && rawSize === 0}
				<CodingFileNotice
					title="This file is empty"
					detail="The agent may still be writing it. Refresh to check again."
				/>
			{:else if mediaKind && unplayable}
				<CodingFileNotice
					title={`This browser can't ${mediaKind === 'video' || mediaKind === 'audio' ? 'play' : 'show'} this ${mediaKind === 'audio' ? 'sound' : mediaKind}`}
					detail="The file may be damaged or in an unsupported format."
					actions={downloadButton}
				/>
			{:else if mediaKind && mediaReady}
				{#key `${previewNonce}|${rawUrl}`}
					<!-- `v` makes Refresh load the file again instead of showing the copy in memory. -->
					<CodingMediaView
						kind={mediaKind}
						framePdf={pdfFrame}
						{name}
						src={`${rawUrl}&v=${previewNonce}`}
						{downloadUrl}
						size={rawSize}
						onfail={(interrupted) => void mediaFailed(interrupted)}
					/>
				{/key}
			{:else if file && view === 'changes' && diffFile}
				{#if !file.exists}
					<p class="border-b bg-muted/50 px-3 py-1.5 text-xs text-muted-foreground">
						This file no longer exists, so only its changes are shown.
					</p>
				{/if}
				{#if diffFile.lines.length === 0}
					<p class="p-3 text-xs text-muted-foreground">
						{diffFile.binary
							? 'Binary file'
							: diffFile.truncated
								? file.exists
									? 'Left out of this large diff. Switch to File to read it.'
									: 'Left out of this large diff.'
								: 'No line changes.'}
					</p>
				{:else}
					<CodingDiffLines lines={diffFile.lines} highlight={target?.start ?? null} />
					{#if diffFile.truncated}
						<p class="px-3 py-1.5 text-xs text-muted-foreground">
							The rest of this file's diff is too long to show.
						</p>
					{/if}
				{/if}
			{:else if file && !file.exists}
				<CodingFileNotice
					title="This file no longer exists"
					detail="It may have been moved or deleted on the coding machine since the agent linked it."
				>
					{#snippet actions()}
						{#if codingFiles?.openChanges}
							<Button
								variant="outline"
								size="sm"
								onclick={() => {
									open = false;
									codingFiles.openChanges?.();
								}}
							>
								Review all changes
							</Button>
						{/if}
					{/snippet}
				</CodingFileNotice>
			{:else if file && binary}
				<CodingFileNotice
					icon={FileIcon}
					title="Binary file"
					detail="This file isn't text, so it can't be shown here."
					actions={downloadButton}
				/>
			{:else if file && view === 'preview' && canPreview}
				{#if htmlUrl}
					<!-- A cut-off page carries its own note (see the route), so it shows in a new tab too. -->
					<div class="relative flex h-full flex-col">
						{#key frameKey}
							<!-- Sandboxed on an opaque origin, like html_render pages (see HTML_RENDER_CSP). -->
							<iframe
								src={htmlUrl}
								title={`Preview of ${name}`}
								sandbox="allow-scripts allow-forms allow-downloads"
								referrerpolicy="no-referrer"
								onload={() => (loadedFrame = frameKey)}
								class="block min-h-0 w-full flex-1 border-0 bg-background focus-visible:ring-1 focus-visible:ring-ring/60 focus-visible:outline-none focus-visible:ring-inset"
							></iframe>
						{/key}
						<!-- Only while the file's page first loads: switching its background reloads it quickly. -->
						{#if loadedFrame === null}
							<div
								class="absolute inset-0 flex items-center justify-center gap-2 bg-background text-sm text-muted-foreground"
							>
								<LoaderCircleIcon class="size-4 animate-spin" /> Rendering page…
							</div>
						{/if}
					</div>
				{:else}
					{#if file.truncated}
						<p class="border-b bg-muted/50 px-3 py-1.5 text-xs text-muted-foreground">
							Only the first part of this {formatCount(Math.round(file.byteLength / 1024))} KB file is
							shown.
						</p>
					{/if}
					<div class="mx-auto max-w-3xl px-6 py-4">
						<Markdown
							content={file.contents}
							streaming={false}
							{conversationId}
							baseDir={dir || null}
						/>
					</div>
				{/if}
			{:else if file}
				{#if file.truncated}
					<p class="sticky left-0 border-b bg-muted/50 px-3 py-1.5 text-xs text-muted-foreground">
						Only the first part of this {formatCount(Math.round(file.byteLength / 1024))} KB file is shown.
					</p>
				{/if}
				{#if pastEnd && target}
					<p class="sticky left-0 border-b bg-muted/50 px-3 py-1.5 text-xs text-muted-foreground">
						Line {formatCount(target.start)} is past the end of this {formatCount(
							lines.length
						)}-line file; it may have changed since the agent linked it.
					</p>
				{/if}
				{#if file.contents.length === 0}
					<p class="p-3 text-xs text-muted-foreground">This file is empty.</p>
				{:else}
					<pre
						class="min-w-max py-1 font-mono text-xs leading-5 [tab-size:4]"
						style:--gutter="{gutter + 2}ch">{#each lines as text, i (i)}{@const n =
								i + 1}{@const state = lineState(n)}{#if removedBefore.has(n)}{@render removed(
									n
								)}{/if}<div
								data-line={n}
								aria-current={n === target?.start ? 'location' : undefined}
								class="flex [contain-intrinsic-size:auto_1.25rem] [content-visibility:auto] {ROW_CLASS[
									state
								]}"><span
									class="sticky left-0 w-(--gutter) shrink-0 border-r pr-2 text-right text-muted-foreground tabular-nums select-none {GUTTER_CLASS[
										state
									]}"
									><span aria-hidden="true">{n}</span>{#if LINE_NOTE[state]}<span class="sr-only"
											>Line {n}, {LINE_NOTE[state]}</span
										>{/if}</span
								><span class="pr-4 pl-3"
									>{#if tokens?.[i]}{#each tokens[i] as token, t (t)}<span style:color={token.color}
												>{token.content}</span
											>{/each}{:else}{text}{/if}</span
								></div>{/each}{#if removedBefore.has(lines.length + 1)}{@render removed(
								lines.length + 1
							)}{/if}</pre>
				{/if}
			{/if}
		</div>
		{#if bootHighlighter}
			<div class="hidden" aria-hidden="true">
				<Markdown content={BOOT_BLOCK} streaming={false} />
			</div>
		{/if}
	</Dialog.Content>
</Dialog.Root>
