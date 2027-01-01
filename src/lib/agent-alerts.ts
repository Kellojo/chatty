// How a finished agent run reaches its owner. An agent set to alert "when it
// matters" ends its final reply with a signal: an HTML comment that Chatty hides
// (see withoutAlertSignal), so it works for Chatty's own agents and coding agents alike, without a tool.

export const AGENT_ALERT_MODES = ['every', 'decides', 'problems'] as const;
/**
 * Which finished runs alert: `every` one, those the agent `decides` matter, or
 * none (`problems`). Failures and questions alert in every mode.
 */
export type AgentAlertMode = (typeof AGENT_ALERT_MODES)[number];

export interface AlertText {
	title: string;
	message: string;
}

/** What a run of a `decides` agent reported. */
export type RunAlert =
	/** Something the user wants to know. `text` is left out of a private run's events. */
	| { kind: 'alert'; text: AlertText | null }
	| { kind: 'nothing-new' }
	/** The agent ended without a signal, so the user is told that. */
	| { kind: 'unreported' };

export const MAX_ALERT_TITLE = 80;
export const MAX_ALERT_MESSAGE = 240;

export const NOTHING_NEW_SIGNAL = '<!-- chatty-no-alert -->';
export const alertSignal = (title: string, message: string) =>
	`<!-- chatty-alert: ${title} | ${message} -->`;

/** An alert may contain an arrow ("€2000 --> €1780"), so it ends at its line's last one. */
const SIGNAL = /<!--\s*chatty-(?:no-alert\s*-->|alert:([\s\S]*?)\s*-->(?![^\n]*-->))/g;

/** One line of plain text, cut to `max` characters. */
function oneLine(text: string, max: number): string {
	const line = text.replace(/[\s\p{Cc}]+/gu, ' ').trim();
	return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line;
}

/** What a run's final reply reports. The last signal counts; an empty alert is none. */
export function parseRunAlert(reply: string): RunAlert {
	const signal = [...reply.matchAll(SIGNAL)].at(-1);
	if (!signal) return { kind: 'unreported' };
	if (signal[1] === undefined) return { kind: 'nothing-new' };
	const [title, ...rest] = signal[1].split('|');
	const text = {
		title: oneLine(title, MAX_ALERT_TITLE),
		message: oneLine(rest.join('|'), MAX_ALERT_MESSAGE)
	};
	return text.title || text.message ? { kind: 'alert', text } : { kind: 'unreported' };
}

const SIGNAL_START = '<!-- chatty-';

/** The reply as readers should see it: without its signal, or the start of one still streaming in. */
export function withoutAlertSignal(reply: string): string {
	const open = reply.lastIndexOf('<!');
	if (open === -1) return reply;
	const tail = reply.slice(open);
	const partial =
		SIGNAL_START.startsWith(tail) || (tail.startsWith(SIGNAL_START) && !/\n|-->/.test(tail));
	return (partial ? reply.slice(0, open) : reply).replace(SIGNAL, '').trimEnd();
}
