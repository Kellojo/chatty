const STORAGE_KEY = 'media-volume';

/**
 * Attach to a `<video>` or `<audio>`: starts it at the volume (and mute) last set on any
 * player in this browser, and remembers changes. iOS only lets the hardware buttons set the
 * volume, so there only mute carries over.
 */
export function rememberVolume(player: HTMLMediaElement): () => void {
	try {
		const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as {
			volume?: unknown;
			muted?: unknown;
		} | null;
		if (typeof saved?.volume === 'number' && saved.volume >= 0 && saved.volume <= 1) {
			player.volume = saved.volume;
		}
		if (typeof saved?.muted === 'boolean') player.muted = saved.muted;
	} catch {
		// Storage is blocked or holds something else: the browser's default volume is fine.
	}
	const save = () => {
		try {
			localStorage.setItem(
				STORAGE_KEY,
				JSON.stringify({ volume: player.volume, muted: player.muted })
			);
		} catch {
			// Not remembered then.
		}
	};
	player.addEventListener('volumechange', save);
	return () => player.removeEventListener('volumechange', save);
}
