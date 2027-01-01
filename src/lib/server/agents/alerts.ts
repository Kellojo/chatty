// Decides whether a finished run alerts its owner, from the agent's alert
// setting and what the run's final reply reported (see $lib/agent-alerts.ts).
import {
	alertSignal,
	NOTHING_NEW_SIGNAL,
	parseRunAlert,
	type AlertText,
	type RunAlert
} from '$lib/agent-alerts.js';
import { config } from '../config.js';
import type { Db } from '../db/index.js';
import { getLastAgentAlert, type AgentRunRow } from '../db/repo/agent-runs.js';
import { parseAlertMode, type AgentRow } from '../db/repo/agents.js';
import { extractText, listLatestMessages } from '../db/repo/messages.js';
import { isAgentRunPrivate } from '../privacy/policy.js';

/** How a successful run is announced. */
export interface RunAnnouncement {
	/** What the agent reported; null when its setting doesn't ask for it. */
	alert: RunAlert | null;
	/** Nobody needs to be told that the run finished. */
	quiet: boolean;
}

/** The newest reply on the shown branch, also when a message of yours already waits behind it. */
function lastReplyText(db: Db, conversationId: string): string {
	const last = listLatestMessages(db, conversationId, 5).findLast((m) => m.role === 'assistant');
	return last ? extractText(JSON.parse(last.parts) as unknown[]) : '';
}

export function announcementFor(
	db: Db,
	agent: Pick<AgentRow, 'alert_mode'> | undefined,
	conversationId: string
): RunAnnouncement {
	const mode = agent ? parseAlertMode(agent) : 'problems';
	if (mode !== 'decides') return { alert: null, quiet: mode === 'problems' };
	const alert = parseRunAlert(lastReplyText(db, conversationId));
	return { alert, quiet: alert.kind === 'nothing-new' };
}

/**
 * The report as it goes out in events: a private run's text stays behind, since
 * events end up in pop-ups and pushes.
 */
export function alertForEvent(db: Db, runId: string, alert: RunAlert | null): RunAlert | null {
	return alert?.kind === 'alert' && isAgentRunPrivate(db, runId)
		? { kind: 'alert', text: null }
		: alert;
}

function describeLastAlert({ text, at }: { text: AlertText; at: number }): string {
	const when = new Date(at).toLocaleString('en-US', { timeZone: config.TZ });
	return `Your last alert (${when}): ${JSON.stringify([text.title, text.message].filter(Boolean).join(': '))}. Don't alert again for the same thing unless it has changed in a way that matters.`;
}

/** Tells an agent that decides itself when to alert how to do so; null for the others. */
export function alertInstructions(
	db: Db,
	agent: Pick<AgentRow, 'id' | 'alert_mode'>,
	run: Pick<AgentRunRow, 'id' | 'user_id'>
): string | null {
	if (parseAlertMode(agent) !== 'decides') return null;
	const last = getLastAgentAlert(db, agent.id, run.user_id, {
		includePrivate: isAgentRunPrivate(db, run.id)
	});
	return [
		'The user is not watching this run; you decide whether it sends them a notification. Write your final reply as usual, with everything they need, then end it with exactly one of these lines, which the chat hides:',
		`${alertSignal('short title', 'one sentence with the key facts')} if your task says to alert, or the user would want to know now or has to act, such as something to approve.`,
		`${NOTHING_NEW_SIGNAL} if it can wait until they look.`,
		...(last ? [describeLastAlert(last)] : [])
	].join('\n');
}
