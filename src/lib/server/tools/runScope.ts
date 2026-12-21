/**
 * One run's lifetime: aborts when any of its source signals does or its wall timer fires,
 * and lets the run race its pending work against that. Listeners on the sources are
 * removed on `dispose()`, so a long-lived turn signal doesn't collect them across runs.
 */
export class RunScope {
	readonly #controller = new AbortController();
	readonly #cleanups: Array<() => void> = [];
	readonly #onAbort: Array<() => void> = [];
	#reason: string | null = null;
	#disposed = false;

	constructor(
		sources: ReadonlyArray<{ signal: AbortSignal | null | undefined; reason: string }>,
		wallMs?: number
	) {
		for (const { signal, reason } of sources) {
			if (!signal) continue;
			if (signal.aborted) {
				this.abort(reason);
				continue;
			}
			const listener = () => this.abort(reason);
			signal.addEventListener('abort', listener, { once: true });
			this.#cleanups.push(() => signal.removeEventListener('abort', listener));
		}
		if (wallMs !== undefined && !this.aborted) {
			const timer = setTimeout(() => this.abort(`timed out after ${wallMs / 1000}s`), wallMs);
			this.#cleanups.push(() => clearTimeout(timer));
		}
	}

	get signal(): AbortSignal {
		return this.#controller.signal;
	}

	get aborted(): boolean {
		return this.#reason !== null;
	}

	/** Why it aborted ("cancelled", "timed out after 30s"), or null. */
	get reason(): string | null {
		return this.#reason;
	}

	abort(reason: string): void {
		if (this.#reason !== null) return;
		this.#reason = reason;
		this.#controller.abort(new Error(reason));
		for (const fn of this.#onAbort.splice(0)) {
			try {
				fn();
			} catch {
				// one failing handler doesn't stop the others
			}
		}
	}

	/** Runs `fn` once when the scope aborts (at once if it already has). */
	onAbort(fn: () => void): void {
		if (this.aborted) fn();
		else this.#onAbort.push(fn);
	}

	/**
	 * Settles with `promise`, or rejects as soon as the scope aborts. A late result of
	 * `promise` is dropped, so work that ignores the signal can't hold the run open.
	 */
	race<T>(promise: Promise<T>): Promise<T> {
		if (this.aborted) {
			promise.catch(() => undefined);
			return Promise.reject(new Error(`Execution stopped: ${this.#reason}`));
		}
		return new Promise<T>((resolve, reject) => {
			const onAbort = () => reject(new Error(`Execution stopped: ${this.#reason}`));
			this.signal.addEventListener('abort', onAbort, { once: true });
			promise.then(
				(v) => {
					this.signal.removeEventListener('abort', onAbort);
					resolve(v);
				},
				(e: unknown) => {
					this.signal.removeEventListener('abort', onAbort);
					reject(e);
				}
			);
		});
	}

	/** Detaches from the sources and stops the wall timer. Idempotent. */
	dispose(): void {
		if (this.#disposed) return;
		this.#disposed = true;
		for (const fn of this.#cleanups.splice(0)) fn();
		this.#onAbort.length = 0;
	}
}
