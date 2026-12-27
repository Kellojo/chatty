import { getContext, setContext } from 'svelte';

/** Fetches the output of a step that was left out of the messages (see `outputNotLoaded`). */
export type ToolOutputLoader = (toolCallId: string) => Promise<string>;

/** Where the image a step opened can be loaded from; null when it can't be. */
export type ToolImageSource = (toolCallId: string) => { url: string; thumbUrl: string } | null;

const KEY = Symbol('tool-output');
const IMAGE_KEY = Symbol('tool-image');

export function setToolOutputLoader(load: ToolOutputLoader): void {
	setContext(KEY, load);
}

/** Undefined where outputs come with the messages: a step without one then has nothing to show. */
export function getToolOutputLoader(): ToolOutputLoader | undefined {
	return getContext<ToolOutputLoader | undefined>(KEY);
}

export function setToolImageSource(source: ToolImageSource): void {
	setContext(IMAGE_KEY, source);
}

/** Undefined where images steps opened can't be shown. */
export function getToolImageSource(): ToolImageSource | undefined {
	return getContext<ToolImageSource | undefined>(IMAGE_KEY);
}
