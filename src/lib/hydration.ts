let hydrated = false;

/**
 * Whether the first page has finished hydrating. False on the server and while the
 * server's markup is being taken over, so code can tell "adopt what's there" from
 * "render from scratch".
 */
export function isAppHydrated(): boolean {
	return hydrated;
}

/** Called once by the root layout when it has mounted. */
export function markAppHydrated(): void {
	hydrated = true;
}

/** Runs `fn` once the browser is idle (Safari has no requestIdleCallback). */
export function whenIdle(fn: () => void, timeout = 2000): void {
	if (typeof requestIdleCallback === 'function') requestIdleCallback(fn, { timeout });
	else setTimeout(fn, 200);
}
