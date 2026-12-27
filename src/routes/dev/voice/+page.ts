import { error } from '@sveltejs/kit';
import { dev } from '$app/env';

/** A dev-only playground for the voice bar; it doesn't exist in builds. */
export function load() {
	if (!dev) error(404);
}
