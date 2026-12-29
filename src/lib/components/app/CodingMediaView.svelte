<script lang="ts">
	import DownloadIcon from '@lucide/svelte/icons/download';
	import ExternalLinkIcon from '@lucide/svelte/icons/external-link';
	import FileTextIcon from '@lucide/svelte/icons/file-text';
	import LoaderCircleIcon from '@lucide/svelte/icons/loader-circle';
	import { Button } from '$lib/components/ui/button/index.js';
	import type { FileMediaKind } from '$lib/coding-file-links.js';
	import { formatBytes } from '$lib/formats.js';
	import { rememberVolume } from '$lib/media-volume.js';
	import CodingFileNotice from './CodingFileNotice.svelte';
	import ImageViewer from './ImageViewer.svelte';

	/** A video, image, sound or PDF from the coding machine, loaded by the browser itself. */
	let {
		kind,
		name,
		src,
		downloadUrl,
		size,
		framePdf,
		onfail
	}: {
		kind: FileMediaKind;
		name: string;
		src: string;
		downloadUrl: string;
		/** In bytes, if known. */
		size: number | null;
		/** Shows a PDF in place, rather than a button that opens it. */
		framePdf: boolean;
		/** It didn't load, or (`interrupted`) stopped loading after it had started. */
		onfail: (interrupted: boolean) => void;
	} = $props();

	let loaded = $state(false);
	let zoomed = $state(false);

	/** Browsers saving data or power wait for a tap before loading, so the controls must show. */
	const showPlayer = () => (loaded = true);
	const playerFailed = (event: Event) =>
		onfail((event.currentTarget as HTMLMediaElement).error?.code === MediaError.MEDIA_ERR_NETWORK);

	/** Puts the keyboard on the player (Space plays), unless the user already moved on. */
	function focusPlayer(player: HTMLMediaElement) {
		const active = document.activeElement;
		if (!active || active === document.body || active.contains(player)) {
			player.focus({ preventScroll: true });
		}
	}

	/** Drawn inside: the box around the player would cut it off. */
	const FOCUS =
		'outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid';

	/**
	 * Leaves room for the dialog's header (two rows on phones) and margins, so all of it shows
	 * without scrolling. The dialog must not be capped below the window's height for this.
	 */
	const FIT =
		'max-h-[calc(100dvh-10.5rem)] sm:max-h-[calc(100dvh-9rem)] short:max-h-[calc(100dvh-5rem)]';
</script>

{#snippet spinner()}
	{#if !loaded}
		<div
			class="pointer-events-none absolute inset-0 flex items-center justify-center gap-2 text-sm {kind ===
			'video'
				? 'text-white/80'
				: 'text-muted-foreground'}"
			role="status"
		>
			<LoaderCircleIcon class="size-4 animate-spin" /> Loading {kind === 'pdf' ? 'PDF' : kind}…
		</div>
	{/if}
{/snippet}

{#if kind === 'video'}
	<div class="relative flex min-h-48 items-center justify-center bg-black">
		<!-- The time fragment makes iOS show the first frame instead of a blank box. -->
		<!-- svelte-ignore a11y_media_has_caption (the agent's own recordings have none) -->
		<video
			{@attach focusPlayer}
			{@attach rememberVolume}
			controls
			playsinline
			preload="metadata"
			aria-label={name}
			src={`${src}#t=0.001`}
			onloadedmetadata={showPlayer}
			onsuspend={showPlayer}
			onerror={playerFailed}
			class={['block w-full', FOCUS, FIT, !loaded && 'opacity-0']}
		></video>
		{@render spinner()}
	</div>
{:else if kind === 'audio'}
	<div class="relative flex min-h-32 items-center p-4 sm:p-6">
		<audio
			{@attach focusPlayer}
			{@attach rememberVolume}
			controls
			preload="metadata"
			aria-label={name}
			{src}
			onloadedmetadata={showPlayer}
			onsuspend={showPlayer}
			onerror={playerFailed}
			class={['w-full rounded-full', FOCUS, !loaded && 'opacity-0']}
		></audio>
		{@render spinner()}
	</div>
{:else if kind === 'image'}
	<div class="relative flex min-h-48 items-center justify-center bg-muted/40">
		<button
			type="button"
			class={[
				'block cursor-zoom-in focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset',
				!loaded && 'opacity-0'
			]}
			disabled={!loaded}
			aria-label={`View ${name} full size`}
			onclick={() => (zoomed = true)}
		>
			<img
				{src}
				alt={name}
				onload={() => (loaded = true)}
				onerror={() => onfail(false)}
				class={['block max-w-full object-contain', FIT]}
			/>
		</button>
		{@render spinner()}
	</div>
	<ImageViewer bind:open={zoomed} {src} alt={name} filename={name} />
{:else if framePdf}
	<div class="relative h-full">
		<iframe {src} title={name} onload={() => (loaded = true)} class="block h-full w-full border-0"
		></iframe>
		{@render spinner()}
	</div>
{:else}
	<CodingFileNotice
		icon={FileTextIcon}
		title="PDF document"
		detail={size === null ? 'Opens in a new tab' : `${formatBytes(size)} · Opens in a new tab`}
	>
		{#snippet actions()}
			<!-- eslint-disable svelte/no-navigation-without-resolve -->
			<Button size="sm" href={src} target="_blank" rel="noopener noreferrer">
				<ExternalLinkIcon /> Open PDF
			</Button>
			<Button size="sm" variant="outline" href={downloadUrl} download={name}>
				<DownloadIcon /> Download
			</Button>
			<!-- eslint-enable svelte/no-navigation-without-resolve -->
		{/snippet}
	</CodingFileNotice>
{/if}
