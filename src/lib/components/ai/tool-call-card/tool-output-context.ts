import { getContext, setContext } from 'svelte';

/** Fetches the output of a step that was left out of the messages (see `outputNotLoaded`). */
export type ToolOutputLoader = (toolCallId: string) => Promise<string>;

const KEY = Symbol('tool-output');

export function setToolOutputLoader(load: ToolOutputLoader): void {
	setContext(KEY, load);
}

/** Undefined where outputs come with the messages: a step without one then has nothing to show. */
export function getToolOutputLoader(): ToolOutputLoader | undefined {
	return getContext<ToolOutputLoader | undefined>(KEY);
}
