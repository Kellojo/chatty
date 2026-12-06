<script lang="ts">
	import PlayIcon from '@lucide/svelte/icons/play';
	import ExternalLinkIcon from '@lucide/svelte/icons/external-link';
	import { getOpenUIRuntime, type OpenUIComponentProps } from '../../context.js';
	import { str } from '../values.js';
	import { youtubeEmbedUrl, youtubeVideo, youtubeWatchUrl } from './media.js';

	let { props }: OpenUIComponentProps<{ video?: unknown; title?: unknown }> = $props();

	const runtime = getOpenUIRuntime();
	const video = $derived(youtubeVideo(props.video));
	const title = $derived(str(props.title)?.trim() || 'YouTube video');
	/** Nothing loads from YouTube until the user asks for it. */
	let playing = $state(false);
</script>

{#if video}
	<div
		data-openui-youtube
		class="relative aspect-video w-full min-w-0 overflow-hidden rounded-xl border border-border/60 bg-muted"
	>
		{#if !playing}
			<!-- A soft light behind the play button and a faint dot grid, so the frame doesn't read as empty. -->
			<div
				class="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_50%_45%,color-mix(in_oklab,var(--background)_85%,transparent),transparent_70%),radial-gradient(color-mix(in_oklab,var(--foreground)_9%,transparent)_1px,transparent_1px)] bg-size-[100%_100%,16px_16px]"
				aria-hidden="true"
			></div>
		{/if}
		{#if playing}
			<iframe
				class="absolute inset-0 size-full border-0"
				src={youtubeEmbedUrl(video)}
				{title}
				allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
				allowfullscreen
				referrerpolicy="strict-origin-when-cross-origin"
				sandbox="allow-scripts allow-same-origin allow-presentation allow-popups"
			></iframe>
		{:else}
			<button
				type="button"
				class="group absolute inset-0 flex size-full cursor-pointer flex-col items-center justify-center gap-2.5 p-4 text-center transition-colors hover:bg-accent/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset"
				aria-label="Play {title}"
				title="Loads from youtube-nocookie.com"
				onclick={() => (playing = true)}
			>
				<span
					class="flex size-14 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-sm transition-transform group-hover:scale-105"
				>
					<PlayIcon class="ml-0.5 size-6 fill-current" aria-hidden="true" />
				</span>
				<span class="line-clamp-1 max-w-full text-sm font-medium text-pretty text-foreground"
					>{title}</span
				>
				<span
					class="rounded-full border border-border bg-background/80 px-2 py-0.5 text-[11px] text-muted-foreground transition-colors group-hover:border-foreground/30 group-hover:text-foreground"
					>youtube-nocookie.com</span
				>
			</button>
			<button
				type="button"
				class="absolute right-2 bottom-2 inline-flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-1 text-[11px] text-muted-foreground hover:bg-background/70 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
				onclick={() => runtime.openUrl(youtubeWatchUrl(video))}
			>
				<ExternalLinkIcon class="size-3" aria-hidden="true" />
				Open on YouTube
			</button>
		{/if}
	</div>
{/if}
