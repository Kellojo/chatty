import { loadMarkdownEngine } from '$lib/components/ai/markdown/index.js';
import { isAppHydrated } from '$lib/hydration.js';
import type { PageLoad } from './$types';

/**
 * Coming from another page there is no server-rendered transcript to show, so the
 * Markdown engine loads along with the chat (it usually has already).
 */
export const load: PageLoad = async ({ data }) => {
	if (isAppHydrated()) await loadMarkdownEngine().catch(() => undefined);
	return data;
};
