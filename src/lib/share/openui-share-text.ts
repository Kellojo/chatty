/**
 * An ```openui program as text for messengers: what its components say. Values only
 * known while it runs (`$variables`, tool results) and components without text (charts,
 * inputs) are left out; a program with nothing else becomes a short note.
 */
import { createParser } from '@openuidev/lang-core';
import { emailText, parseEmails } from '$lib/components/ai/markdown/email-payload.js';
import {
	fullAirport,
	parseFlights,
	stopsText,
	type FlightTime
} from '$lib/components/ai/markdown/flights-payload.js';
import { OPENUI_ROOT, openuiLibrary } from '$lib/openui/library.js';
import { normalizeOpenUI } from '$lib/openui/normalize.js';
import { linkText, tableText, wrap } from './share-format.js';

const NOTE = '[Interactive content]';

type Props = Record<string, unknown>;

let schema: ReturnType<typeof openuiLibrary.toJSONSchema> | undefined;

const str = (v: unknown): string =>
	typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '';
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const rec = (v: unknown): Props =>
	typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Props) : {};
const bold = (v: unknown): string => wrap(str(v), '*');
const lines = (...parts: string[]) => parts.filter(Boolean).join('\n');
/** `title` with the details that are set after it. */
const withDetails = (title: unknown, ...details: unknown[]) =>
	[str(title), ...details.map(str)].filter(Boolean).join(' · ');

export function openuiShareText(source: string, markdown: (text: string) => string): string {
	/** The text of a component's props; null when it has none of its own. */
	const components: Record<string, (p: Props) => string> = {
		Title: (p) => bold(p.text),
		Text: (p) => markdown(str(p.text)),
		Markdown: (p) => markdown(str(p.text)),
		Caption: (p) => str(p.text),
		Label: (p) => str(p.text),
		Badge: (p) => str(p.text),
		Card: (p) => lines(bold(p.title), str(p.subtitle), render(p.children)),
		Stat: (p) => {
			const [label, value, delta] = [str(p.label), str(p.value), str(p.delta)];
			return value && `${label}: ${bold(value)}${delta ? ` (${delta})` : ''}`;
		},
		ListItem: (p) => withDetails(p.title, p.description, p.trailing),
		List: (p) =>
			list(p.items)
				.map((item) => str(item) || render(item))
				.filter(Boolean)
				.map((text, i) => `${p.ordered === true ? `${i + 1}.` : '-'} ${text}`)
				.join('\n'),
		Checklist: (p) =>
			lines(
				bold(p.title),
				...list(p.items)
					.map(str)
					.filter(Boolean)
					.map((t) => `☐ ${t}`)
			),
		Table: (p) =>
			tableText(
				list(p.columns).map(str),
				list(p.rows).map((row) => list(row).map(str))
			),
		Link: (p) => linkText(str(p.text), str(p.url)),
		Links: (p) =>
			lines(
				bold(p.title) || '*Sources*',
				...list(p.urls)
					.map(str)
					.filter(Boolean)
					.map((url, i) => `${i + 1}. ${url}`)
			),
		Quote: (p) => lines(str(p.text).replace(/^/gm, '> '), p.cite ? `— ${str(p.cite)}` : ''),
		Code: (p) => `\`\`\`\n${str(p.code)}\n\`\`\``,
		Math: (p) => str(p.tex) && markdown(`$$${str(p.tex)}$$`),
		Email: (p) =>
			(parseEmails(JSON.stringify(p.emails ?? null))?.emails ?? [])
				.map(emailText)
				.join('\n\n———\n\n'),
		Todos: (p) =>
			lines(
				bold(p.title),
				...list(p.items)
					.map(rec)
					.filter((t) => str(t.title))
					.map(
						(t) =>
							`${t.done === true ? '☑' : '☐'} ${withDetails(t.title, dateText(t.due), t.notes)}`
					)
			),
		Events: (p) =>
			lines(
				bold(p.title),
				...list(p.events)
					.map(rec)
					.filter((e) => str(e.title))
					.map(
						(e) => `- ${withDetails(e.title, dateText(e.start), e.venue, e.city, e.price, e.url)}`
					)
			),
		Flights: (p) =>
			lines(
				bold(p.title),
				...(parseFlights(JSON.stringify(p.flights ?? null))?.options ?? []).map((o) =>
					lines(
						...o.legs.map(
							(l, i) =>
								`${i === 0 ? '-' : ' '} ${withDetails(
									`${fullAirport(l.from)} → ${fullAirport(l.to)}`,
									[timeText(l.depart), timeText(l.arrive, l.depart.date)]
										.filter(Boolean)
										.join(' – '),
									[l.airline, l.flight].filter(Boolean).join(' '),
									l.duration,
									stopsText(l)
								)}`
						),
						[o.price, o.cabin, o.bags, o.notes, o.url]
							.filter(Boolean)
							.join(' · ')
							.replace(/^(?=.)/, '  ')
					)
				)
			),
		Map: (p) =>
			lines(
				bold(p.title),
				...list(p.markers)
					.map(rec)
					.filter((m) => str(m.name))
					.map((m, i) => `${i + 1}. ${withDetails(m.name, m.address, m.phone, m.website, m.notes)}`)
			),
		Mealplan: (p) =>
			lines(
				bold(p.title),
				...list(p.items)
					.map(rec)
					.filter((m) => str(m.name))
					.map((m) => `- ${withDetails(dateText(m.date), m.slot, m.name)}`)
			),
		File: (p) => str(p.name) && `[File: ${str(p.name)}]`,
		Chart: (p) => (str(p.title) ? `[Chart: ${str(p.title)}]` : '[Chart]')
	};

	/** A component, a list of them, or plain text. Unknown containers show what's in them. */
	function render(node: unknown): string {
		if (Array.isArray(node)) return node.map(render).filter(Boolean).join('\n\n');
		if (typeof node === 'string') return node.trim();
		const { type, typeName, props } = rec(node);
		if (type !== 'element' || typeof typeName !== 'string') return '';
		return Object.hasOwn(components, typeName)
			? components[typeName](rec(props))
			: render(rec(props).children);
	}

	try {
		schema ??= openuiLibrary.toJSONSchema();
		const { root } = createParser(schema, OPENUI_ROOT).parse(normalizeOpenUI(source, schema));
		return render(root) || NOTE;
	} catch {
		return NOTE;
	}
}

/** A flight's departure or arrival; the date is left out when it is `known` already. */
function timeText({ date, time }: FlightTime, known?: string | null): string {
	if (!date || date === known) return time ?? '';
	return dateText(time ? `${date}T${time}` : date);
}

/** `2026-11-14T20:00` as a date people read. The time is the writer's, so no zone conversion. */
function dateText(value: unknown): string {
	const match = /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}:\d{2}))?/.exec(str(value));
	if (!match) return str(value);
	const day = new Date(`${match[1]}T12:00:00Z`);
	if (Number.isNaN(day.getTime())) return str(value);
	const date = new Intl.DateTimeFormat(undefined, {
		weekday: 'short',
		day: 'numeric',
		month: 'short',
		timeZone: 'UTC'
	}).format(day);
	return match[2] ? `${date}, ${match[2]}` : date;
}
