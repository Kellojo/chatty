// Adds our own handlers to the generated service worker (vite.config.ts).
//
// @vite-pwa/sveltekit 2 dropped workbox's `importScripts` option for generated workers.
// It writes sw.js right before the adapter copies the client files, so this wraps the
// adapter to add the call in between.

import { readFile, writeFile } from 'node:fs/promises';
import type { Adapter } from '@sveltejs/kit';

const SERVICE_WORKER = '.svelte-kit/output/client/sw.js';

/** `adapter`, with `scripts` (paths on the site) imported by the service worker. */
export function withImportScripts(adapter: Adapter, scripts: string[]): Adapter {
	return {
		...adapter,
		async adapt(builder) {
			const worker = await readFile(SERVICE_WORKER, 'utf8');
			const call = `importScripts(${scripts.map((s) => JSON.stringify(s)).join(', ')});\n`;
			if (!worker.startsWith(call)) await writeFile(SERVICE_WORKER, call + worker);
			await adapter.adapt(builder);
		}
	};
}
