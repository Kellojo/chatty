import { createLogger } from './logger.js';

const log = createLogger('server');

/** Every signed-in page, as lazy imports. */
const PAGES = import.meta.glob([
	'../../routes/(app)/**/+{page,layout}.svelte',
	'../../routes/(app)/**/+{page,layout}.server.ts'
]);

/**
 * Loads the modules of the app's pages: first those people open first, then the rest.
 * SvelteKit imports a page's code on its first request, so without this the first
 * visit after a restart waits for it (seconds, on a slow disk).
 */
export async function warmUpPages(): Promise<void> {
	try {
		await Promise.all([
			import('../../routes/+layout.svelte'),
			import('../../routes/+layout.server.js'),
			import('../../routes/(app)/+layout.svelte'),
			import('../../routes/(app)/+layout.server.js'),
			import('../../routes/(app)/+page.svelte'),
			import('../../routes/(app)/+page.server.js'),
			import('../../routes/(app)/chat/[id]/+page.svelte'),
			import('../../routes/(app)/chat/[id]/+page.server.js')
		]);
		// One at a time, so requests get their turn in between.
		for (const load of Object.values(PAGES)) {
			await load();
			await new Promise((resolve) => setImmediate(resolve));
		}
	} catch (e) {
		// Only a head start: the request itself reports a page that fails to load.
		log.warn('Could not preload pages', { message: e instanceof Error ? e.message : String(e) });
	}
}
