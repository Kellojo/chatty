/** A coding agent's tool output that T3 left out of the thread; it can be fetched on its own. */

export const OUTPUT_NOT_LOADED = 'Output not loaded';

export function outputNotLoaded(output: unknown): boolean {
	return (
		!!output &&
		typeof output === 'object' &&
		(output as { note?: unknown }).note === OUTPUT_NOT_LOADED
	);
}
