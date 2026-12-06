import { getContext, setContext } from 'svelte';

/**
 * What an OpenUI program knows about the widget it is rendering: why its data
 * didn't fit, in plain words, and a way for the widget's error card to take
 * over reporting it, so the program's own warning row doesn't say it twice.
 */
export interface WidgetIssue {
	/** The program's plain-language reason this widget's data didn't fit, when it has one. */
	readonly reason: string | undefined;
	/** The widget is showing its error card: leave the issue out of the warning row. Returns the undo. */
	claim(): () => void;
}

const KEY = Symbol('widget-issue');

export function setWidgetIssue(issue: WidgetIssue): void {
	setContext(KEY, issue);
}

/** Undefined outside an OpenUI program (a plain fence, a test). */
export function getWidgetIssue(): WidgetIssue | undefined {
	return getContext<WidgetIssue | undefined>(KEY);
}
