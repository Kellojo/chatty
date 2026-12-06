import { getContext, setContext } from 'svelte';

/**
 * Hosts whose remote images in replies load without a click, through the
 * image proxy (see `image-url.ts`). Shared app-wide and persisted as a user
 * setting; added from an image's placeholder, removed in settings.
 */
export class TrustedImageHosts {
	#hosts = $state<string[]>([]);

	constructor(initial: readonly string[]) {
		this.#hosts = [...initial];
	}

	get hosts(): readonly string[] {
		return this.#hosts;
	}

	has(host: string): boolean {
		return this.#hosts.includes(host.toLowerCase());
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
		try {
			const res = await fetch('/api/user/settings', {
				method: 'PUT',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ trustedImageHosts: this.#hosts })
			});
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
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
