import { EVENT_LABELS, isStoppedRun, ordinal } from '$lib/agent-labels.js';
import { describeCron, parseCron } from '$lib/cron.js';
import { formatTime } from '$lib/datetime.js';
import type { AgentEventName, AgentRun, AgentTriggerType } from '$lib/types.js';
import type { TimeFormat } from '$lib/user-settings.js';

/**
 * Shared presentation for agents (the Agents page and the ```agent chat widget):
 * a stable per-agent colour and plain sentences for when an agent runs.
 */

/** Full class strings so Tailwind keeps them: tile background, icon colour and ring. */
const HUES = [
	'bg-sky-100 text-sky-700 ring-sky-300/70 dark:bg-sky-400/20 dark:text-sky-300 dark:ring-sky-400/30',
	'bg-violet-100 text-violet-700 ring-violet-300/70 dark:bg-violet-400/20 dark:text-violet-300 dark:ring-violet-400/30',
	'bg-emerald-100 text-emerald-700 ring-emerald-300/70 dark:bg-emerald-400/20 dark:text-emerald-300 dark:ring-emerald-400/30',
	'bg-amber-100 text-amber-700 ring-amber-300/70 dark:bg-amber-400/20 dark:text-amber-300 dark:ring-amber-400/30',
	'bg-rose-100 text-rose-700 ring-rose-300/70 dark:bg-rose-400/20 dark:text-rose-300 dark:ring-rose-400/30',
	'bg-teal-100 text-teal-700 ring-teal-300/70 dark:bg-teal-400/20 dark:text-teal-300 dark:ring-teal-400/30',
	'bg-indigo-100 text-indigo-700 ring-indigo-300/70 dark:bg-indigo-400/20 dark:text-indigo-300 dark:ring-indigo-400/30',
	'bg-orange-100 text-orange-700 ring-orange-300/70 dark:bg-orange-400/20 dark:text-orange-300 dark:ring-orange-400/30'
];

/** A stable colour per agent (hashed from its id), so agents are told apart at a glance. */
export function agentHue(id: string): string {
	let h = 0;
	for (const ch of id) h = (Math.imul(h, 31) + ch.charCodeAt(0)) | 0;
	return HUES[Math.abs(h) % HUES.length];
}

/** How a run ended, as the coloured squares of a run strip show it. */
export type RunKind = 'success' | 'failed' | 'stopped' | 'waiting' | 'running' | 'dismissed';

/** Label and square colour per run kind, shared by the Agents page and the run history. */
export const RUN_KINDS: Record<RunKind, { label: string; class: string }> = {
	success: { label: 'Succeeded', class: 'bg-emerald-500 dark:bg-emerald-400/90' },
	failed: { label: 'Failed', class: 'bg-red-500 dark:bg-red-400/90' },
	stopped: { label: 'Stopped', class: 'bg-muted-foreground/35' },
	waiting: { label: 'Waiting for reply', class: 'bg-amber-400' },
	running: {
		label: 'Running',
		class: 'bg-sky-500 animate-pulse motion-reduce:animate-none dark:bg-sky-400'
	},
	dismissed: { label: 'Unanswered', class: 'bg-amber-400/40 dark:bg-amber-300/30' }
};

export function runKind(run: Pick<AgentRun, 'status' | 'error'>): RunKind {
	if (run.status === 'failed') return isStoppedRun(run) ? 'stopped' : 'failed';
	if (run.status === 'awaiting_input') return 'waiting';
	return run.status;
}

function clock(time: string, timeFormat: TimeFormat): string {
	const [h, m] = time.split(':').map(Number);
	return formatTime(new Date(2000, 0, 1, h, m).getTime(), timeFormat);
}

const weekdayName = (day: number) =>
	// 2024-01-07 is a Sunday, so day n of that week is weekday n.
	new Intl.DateTimeFormat(undefined, { weekday: 'long' }).format(new Date(2024, 0, 7 + day));

/** "0 9 * * 1-5" → "Runs every weekday at 9:00 AM". */
export function scheduleSentence(cron: string | null | undefined, timeFormat: TimeFormat): string {
	if (!cron) return 'Runs on a schedule';
	const spec = parseCron(cron);
	const described = () => {
		const text = describeCron(cron, timeFormat);
		return text ? `Runs ${text.charAt(0).toLowerCase()}${text.slice(1)}` : cron;
	};
	if (!spec) return described();
	switch (spec.kind) {
		case 'minutes':
			return spec.every === 1 ? 'Runs every minute' : `Runs every ${spec.every} minutes`;
		case 'hourly':
			if (spec.every > 1) return `Runs every ${spec.every} hours`;
			return spec.minute
				? `Runs hourly at :${String(spec.minute).padStart(2, '0')}`
				: 'Runs every hour';
		case 'daily':
			return `Runs every day at ${clock(spec.time, timeFormat)}`;
		case 'monthly':
			return `Runs monthly on the ${ordinal(spec.day)} at ${clock(spec.time, timeFormat)}`;
		case 'weekly': {
			const days = [...spec.days].sort((a, b) => a - b).join(',');
			const at = clock(spec.time, timeFormat);
			if (days === '1,2,3,4,5') return `Runs every weekday at ${at}`;
			if (days === '0,6') return `Runs weekends at ${at}`;
			if (spec.days.length === 1) return `Runs every ${weekdayName(spec.days[0])} at ${at}`;
			return described();
		}
	}
}

export type TriggerFacts = {
	triggerType: AgentTriggerType;
	cron: string | null | undefined;
	event: AgentEventName | null | undefined;
	every: number | null | undefined;
};

/** When an agent runs, in one plain sentence ("Runs on every 3rd new chat", "Chat persona"). */
export function triggerSentence(t: TriggerFacts, timeFormat: TimeFormat): string {
	switch (t.triggerType) {
		case 'schedule':
			return scheduleSentence(t.cron, timeFormat);
		case 'event': {
			const what = t.event ? EVENT_LABELS[t.event].toLowerCase() : 'an event';
			const every = t.every ?? 1;
			return every > 1 ? `Runs on every ${ordinal(every)} ${what}` : `Runs on ${what}`;
		}
		case 'persona':
			return 'Chat persona';
		case 'http':
			return 'Runs when called via the HTTP API';
		default:
			return 'Runs when you start it';
	}
}

/** Whether the schedule sentence already says the time ("Runs every day at 9:00 AM"). */
export function scheduleNamesTime(t: Pick<TriggerFacts, 'triggerType' | 'cron'>): boolean {
	if (t.triggerType !== 'schedule' || !t.cron) return false;
	const kind = parseCron(t.cron)?.kind;
	return kind === 'daily' || kind === 'weekly' || kind === 'monthly';
}

const dayStart = (ms: number) => {
	const d = new Date(ms);
	return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
};

/**
 * "in 25 min" / "in 2h" within the day, then "tomorrow at 9:00 AM", "Friday at …",
 * or "Mar 3 at …" further out. Leave the time off when the schedule sentence names it.
 */
export function nextRunPhrase(
	ms: number,
	timeFormat: TimeFormat,
	withTime: boolean,
	now = Date.now()
): string {
	const diff = ms - now;
	if (diff < 60_000) return 'any moment';
	if (diff < 3600_000) return `in ${Math.round(diff / 60_000)} min`;
	const days = Math.round((dayStart(ms) - dayStart(now)) / (24 * 3600_000));
	if (days === 0) return `in ${Math.round(diff / 3600_000)}h`;
	const day =
		days === 1
			? 'tomorrow'
			: days > 0 && days < 6
				? new Intl.DateTimeFormat(undefined, { weekday: 'long' }).format(ms)
				: new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(ms);
	return withTime ? `${day} at ${formatTime(ms, timeFormat)}` : day;
}
