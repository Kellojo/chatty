/**
 * Payload parsing for the ```todos widget: reminders, tasks and to-dos, e.g.
 * Apple Reminders items passed through from a reminders tool. Due times are
 * wall-clock times like the events widget's (`2026-11-14T09:00`); an instant
 * with an offset is shown in the payload's `timeZone` (or the viewer's).
 */

import { hexColor, parseMoment, sortKey, type Moment } from './events-payload.js';

export type Priority = 'high' | 'medium' | 'low';

export type Todo = {
	key: string;
	title: string;
	done: boolean;
	due: Moment | null;
	priority: Priority | null;
	flagged: boolean;
	notes: string | null;
	/** The list (Reminders list, project) the item belongs to. */
	list: string | null;
	color: string | null;
};

/** Items of one list: open ones by due date, completed ones in payload order. */
export type TodoGroup = { name: string | null; color: string | null; open: Todo[]; done: Todo[] };

export type TodoList = {
	title: string | null;
	groups: TodoGroup[];
	open: number;
	done: number;
	/** The payload's (valid) zone, so "today" and "overdue" are judged there. */
	timeZone: string | null;
};

const MAX_ITEMS = 80;

const rec = (v: unknown): Record<string, unknown> | null =>
	typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
const str = (v: unknown): string | null =>
	typeof v === 'string' && v.trim() ? v.replace(/\s+/g, ' ').trim() : null;

function isValidZone(tz: string): boolean {
	try {
		new Intl.DateTimeFormat('en', { timeZone: tz });
		return true;
	} catch {
		return false;
	}
}

/**
 * Words ("high", "!!!") or numbers. Numbers follow iCalendar, which Apple
 * Reminders uses: 1–4 high, 5 medium, 6–9 low, 0 none.
 */
function priorityOf(v: unknown): Priority | null {
	if (typeof v === 'number' || (typeof v === 'string' && /^\d+$/.test(v.trim()))) {
		const n = Number(v);
		return n >= 1 && n <= 4 ? 'high' : n === 5 ? 'medium' : n >= 6 && n <= 9 ? 'low' : null;
	}
	const s = str(v)?.toLowerCase();
	if (!s) return null;
	if (/^(high|urgent|!!!)$/.test(s)) return 'high';
	if (/^(medium|normal|!!)$/.test(s)) return 'medium';
	if (/^(low|!)$/.test(s)) return 'low';
	return null;
}

function doneOf(t: Record<string, unknown>): boolean {
	if (t.done === true || t.completed === true || t.isCompleted === true) return true;
	if (str(t.completionDate) || str(t.completedAt)) return true;
	return /^(done|complete|completed|finished|closed)$/i.test(str(t.status) ?? '');
}

function parseTodo(v: unknown, i: number, timeZone: string | undefined): Todo | null {
	const t = rec(v);
	const title = t
		? (str(t.title) ?? str(t.name) ?? str(t.text) ?? str(t.content))
		: typeof v === 'string'
			? str(v)
			: null;
	if (!title) return null;
	if (!t)
		return {
			key: `todo-${i}`,
			title,
			done: false,
			due: null,
			priority: null,
			flagged: false,
			notes: null,
			list: null,
			color: null
		};
	const listRec = rec(t.list) ?? rec(t.calendar);
	return {
		key: str(t.id) ?? `todo-${i}`,
		title,
		done: doneOf(t),
		due: parseMoment(t.due ?? t.dueDate ?? t.dueDateTime ?? t.deadline, timeZone),
		priority: priorityOf(t.priority),
		flagged: t.flagged === true || t.isFlagged === true,
		notes: str(t.notes) ?? str(t.body) ?? str(t.description),
		list:
			str(listRec?.title) ??
			str(listRec?.name) ??
			str(t.list) ??
			str(t.listName) ??
			str(t.project) ??
			str(t.calendar),
		color: hexColor(t.color ?? listRec?.color)
	};
}

export function parseTodos(code: string, viewerTimeZone?: string): TodoList | null {
	let parsed: unknown;
	try {
		parsed = JSON.parse(code);
	} catch {
		return null;
	}
	const root = rec(parsed);
	const list = Array.isArray(parsed)
		? parsed
		: (root?.items ?? root?.todos ?? root?.reminders ?? root?.tasks);
	if (!Array.isArray(list)) return null;
	const tzIn = str(root?.timeZone);
	const zone = tzIn && isValidZone(tzIn) ? tzIn : null;

	const todos = list
		.slice(0, MAX_ITEMS)
		.map((t, i) => parseTodo(t, i, zone ?? viewerTimeZone))
		.filter((t): t is Todo => t !== null);
	// An item list that held entries but none readable is broken, not empty.
	if (list.length > 0 && todos.length === 0) return null;

	const groups = new Map<string, TodoGroup>();
	for (const todo of todos) {
		const key = todo.list ?? '';
		let group = groups.get(key);
		if (!group) {
			group = { name: todo.list, color: null, open: [], done: [] };
			groups.set(key, group);
		}
		group.color ??= todo.color;
		(todo.done ? group.done : group.open).push(todo);
	}
	// Dated items first, soonest first; undated ones keep their order (Array.sort is stable).
	const dueKey = (t: Todo) => (t.due ? sortKey(t.due) : '￿');
	for (const group of groups.values())
		group.open.sort((a, b) => dueKey(a).localeCompare(dueKey(b)));

	const done = todos.filter((t) => t.done).length;
	return {
		title: str(root?.title),
		groups: [...groups.values()],
		open: todos.length - done,
		done,
		timeZone: zone
	};
}
