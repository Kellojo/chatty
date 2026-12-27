import { error } from '@sveltejs/kit';
import { readFile } from 'node:fs/promises';
import { dev } from '$app/environment';
import { buildDesignPlayground } from '$lib/dev/design-playground.js';
import type { UIMessage } from '$lib/types.js';

interface Sample {
	name: string;
	messages: UIMessage[];
	/** Data URLs of the images steps opened, by tool call. */
	images?: Record<string, string>;
}

/** Local conversations to compare with (gitignored): a JSON array of samples. */
const SAMPLES_FILE = 'data/chat-log-samples.json';

/** A dev-only page; it doesn't exist in builds. */
export async function load() {
	if (!dev) error(404);
	const local = await readFile(SAMPLES_FILE, 'utf8').catch(() => null);
	const samples: Sample[] = local
		? JSON.parse(local)
		: [
				{
					name: 'Design playground',
					messages: buildDesignPlayground().map(
						({ role, parts, status, error }, i) =>
							({ id: `playground-${i}`, role, parts, metadata: { status, error } }) as UIMessage
					)
				}
			];
	return { samples };
}
