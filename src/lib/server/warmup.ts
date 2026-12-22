import { createLogger } from './logger.js';

const log = createLogger('server');

/**
 * Loads the modules of the pages people open first. SvelteKit imports a page's code on
 * its first request, so without this the first visit after a restart waits for it.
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
	} catch (e) {
		// Only a head start: the request itself reports a page that fails to load.
		log.warn('Could not preload pages', { message: e instanceof Error ? e.message : String(e) });
	}
}
