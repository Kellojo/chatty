import { getContext, setContext } from 'svelte';

/**
 * Hosts whose remote images in replies load without a click, through the
 * image proxy (see `image-url.ts`). Shared app-wide and persisted as a user
 * setting; added from an image's placeholder, removed in settings.
 */
export class TrustedImageHosts {
	#hosts = $state<string[]>([]);
	/** The hosts the server has: `#hosts` changes first, before its save went through. */
	#saved = $state<string[]>([]);

	constructor(initial: readonly string[]) {
		this.#hosts = [...initial];
		this.#saved = [...initial];
	}

	get hosts(): readonly string[] {
		return this.#hosts;
	}

	has(host: string): boolean {
		return this.#hosts.includes(host.toLowerCase());
	}

	/** Whether the server knows `host` is trusted, so the image proxy already serves it. */
	isSaved(host: string): boolean {
		return this.#saved.includes(host.toLowerCase());
	}

	/** Adds or removes `host`; resolves false (and rolls back) when it couldn't be saved. */
	set(host: string, trusted: boolean): Promise<boolean> {
		const h = host.toLowerCase();
		const previous = this.#hosts;
		if (trusted === previous.includes(h)) return Promise.resolve(true);
		this.#hosts = trusted ? [...previous, h] : previous.filter((x) => x !== h);
		return this.#save(previous);
	}

	async #save(previous: string[]): Promise<boolean> {
		const hosts = this.#hosts;
		try {
			const res = await fetch('/api/user/settings', {
				method: 'PUT',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ trustedImageHosts: hosts })
			});
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			this.#saved = hosts;
			return true;
		} catch {
			this.#hosts = previous;
			return false;
		}
	}
}

const KEY = Symbol('trusted-image-hosts');

export function setTrustedImageHosts(hosts: TrustedImageHosts) {
	setContext(KEY, hosts);
}

export function getTrustedImageHosts(): TrustedImageHosts | undefined {
	return getContext<TrustedImageHosts | undefined>(KEY);
}
