/** How long a page may wait for a slow part before it opens without it. */
export const PAGE_WAIT_MS = 50;

/**
 * For page loads: `work` that depends on something slow (an MCP server, another
 * service). Usually it is ready at once and the page simply contains it. When it
 * isn't, the page opens without it and SvelteKit streams it in later: `value` is then
 * still a promise, which the page reads with `streamed` ($lib/state/streamed.svelte).
 * Wrapped in an object because an async function can't return a promise as such.
 */
export async function orStream<T>(
	work: Promise<T>,
	waitMs = PAGE_WAIT_MS
): Promise<{ value: T | Promise<T> }> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const late = new Promise<{ value: Promise<T> }>((resolve) => {
		timer = setTimeout(() => resolve({ value: work }), waitMs);
	});
	try {
		return await Promise.race([work.then((value) => ({ value })), late]);
	} finally {
		clearTimeout(timer);
	}
}
