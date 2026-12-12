/**
 * What the Image and YouTube components may load. Model output never loads
 * anything remote on its own (see `ai/markdown/image-url.ts`): a remote image
 * or video only loads after the user clicks its placeholder, which names the
 * host it comes from. The one exception is an image the reply's own tool
 * results returned, which the Image component shows through the image proxy.
 * Inline images and files in the chat's workspace aren't remote: they show
 * straight away.
 */
import { inlineImageUrl } from '$lib/components/ai/markdown/image-url.js';
import { workspaceFilePath, workspaceFileUrl } from '$lib/workspace-files.js';
import { safeUrl } from '../../context.js';

export type ImageSource =
	/** An inline `data:image/` URI: nothing is fetched, so it shows straight away. */
	| { kind: 'inline'; src: string }
	/** A file in the chat's workspace (one a tool downloaded or made): same-origin, so it shows straight away. */
	| { kind: 'workspace'; src: string; path: string }
	/** An http(s) URL: shown after a click, or through the proxy when a tool returned it. */
	| { kind: 'remote'; src: string; host: string };

/**
 * Where an Image's `src` comes from, or null when it may not be shown at all.
 * A relative path names a file in the workspace of `conversationId`; outside a
 * conversation (the gallery, a share view) there is no workspace to load it from.
 */
export function imageSource(v: unknown, conversationId?: string | null): ImageSource | null {
	const inline = inlineImageUrl(v);
	if (inline) return { kind: 'inline', src: inline };
	const path = conversationId ? workspaceFilePath(v) : null;
	if (path && conversationId) {
		return { kind: 'workspace', src: workspaceFileUrl(conversationId, path), path };
	}
	const url = safeUrl(v);
	if (!url) return null;
	const parsed = new URL(url);
	// Credentials in a URL hide the real host behind a lookalike prefix.
	if (parsed.username || parsed.password) return null;
	return { kind: 'remote', src: url, host: parsed.hostname };
}

const ID = /^[\w-]{11}$/;
const HOSTS = new Set([
	'youtube.com',
	'www.youtube.com',
	'm.youtube.com',
	'music.youtube.com',
	'youtube-nocookie.com',
	'www.youtube-nocookie.com'
]);

export interface YouTubeVideo {
	id: string;
	/** Where to start, in seconds (`t=90`, `t=1m30s`, `start=90`). */
	start?: number;
}

function seconds(v: string | null): number | undefined {
	const m = v?.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/);
	if (!m || !v) return undefined;
	const total = Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0);
	return total > 0 ? total : undefined;
}

/**
 * A YouTube video from a bare 11-character id or a youtube.com / youtu.be URL
 * (watch, embed, shorts, live), or null for anything else.
 */
export function youtubeVideo(v: unknown): YouTubeVideo | null {
	if (typeof v !== 'string') return null;
	const s = v.trim();
	if (ID.test(s)) return { id: s };
	const href = safeUrl(s);
	if (!href) return null;
	const url = new URL(href);
	const host = url.hostname.toLowerCase();
	let id: string | undefined;
	if (host === 'youtu.be') id = url.pathname.split('/')[1];
	else if (HOSTS.has(host)) {
		const [, first, second] = url.pathname.split('/');
		id = first === 'watch' ? (url.searchParams.get('v') ?? undefined) : undefined;
		if (['embed', 'shorts', 'live', 'v'].includes(first)) id = second;
	}
	if (!id || !ID.test(id)) return null;
	const start = seconds(url.searchParams.get('t') ?? url.searchParams.get('start'));
	return start ? { id, start } : { id };
}

/** The privacy-enhanced embed URL, playing on load (the user clicked to get here). */
export function youtubeEmbedUrl(video: YouTubeVideo): string {
	const params = new URLSearchParams({ autoplay: '1', rel: '0' });
	if (video.start) params.set('start', String(video.start));
	return `https://www.youtube-nocookie.com/embed/${video.id}?${params}`;
}

export const youtubeWatchUrl = (video: YouTubeVideo): string =>
	`https://www.youtube.com/watch?v=${video.id}${video.start ? `&t=${video.start}s` : ''}`;
