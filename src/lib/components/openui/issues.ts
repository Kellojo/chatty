import type { OpenUIError } from '@openuidev/lang-core';

/**
 * Plain-language versions of the parser's errors, for the warning row under
 * a program that rendered only in part and for the card when nothing did.
 */

/** Something in a finished program that couldn't be shown, in plain language. */
export interface OpenUIIssue {
	/** The component it concerns, when known: what the summary names. */
	component?: string;
	/** A short name for the kind of failure, for the collapsed summary ("Sparkline isn’t available"). */
	title: string;
	/** The full sentence, for the expanded list and the card. */
	text: string;
	/** The statement it came from (`spark` in `spark = Sparkline(…)`), to point at its line. */
	statementId?: string;
	/** The parser's own wording, kept as a tooltip for whoever debugs the prompt. */
	detail: string;
}

const fieldName = (path: string | undefined) => path?.replace(/^\//, '').replaceAll('/', '.') ?? '';

function joinWords(words: string[]): string {
	return words.length < 2
		? (words[0] ?? '')
		: `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
}

/** The parser's first clause (`… — signature: …` follows it), as a sentence. */
function plainMessage(message: string): string {
	const clause = message.split(' — ', 1)[0].trim();
	const sentence = clause.charAt(0).toUpperCase() + clause.slice(1);
	return /[.!?]$/.test(sentence) ? sentence : `${sentence}.`;
}

const KINDS: Record<string, string> = {
	string: 'text',
	number: 'a number',
	integer: 'a whole number',
	boolean: 'true or false',
	object: 'an object',
	array: 'a list',
	null: 'nothing'
};
/** A JSON type in plain words (`string` → “text”). */
const kindOf = (type: string) => KINDS[type] ?? type;

type ParserError = Pick<OpenUIError, 'code' | 'message' | 'component' | 'path' | 'statementId'>;

/** lang-core's words for a throw while evaluating a prop: `Evaluating prop "data" on Weather failed: @Tool threw: …`. */
const TOOL_THREW =
	/^Evaluating prop "([^"]+)" on \w+ failed: @Tool threw: (.+)$|@Tool threw: (.+)$/;

/**
 * An `@Tool(…)` that found no result, from its error: the prop it fed and
 * why (“The “now” tool wasn’t called in this reply”). Null for other errors.
 */
export function missingToolResult(message: string): { prop?: string; text: string } | null {
	const match = TOOL_THREW.exec(message);
	if (!match) return null;
	return match[1] ? { prop: match[1], text: match[2] } : { text: match[3] };
}

const isMissing = (error: ParserError) =>
	(error.code === 'missing-required' || error.code === 'null-required') &&
	fieldName(error.path) !== '';

/**
 * Which error names a part's problem best when it has several: the cause
 * (`Slider("text")` got a string for its value) before its knock-on effects
 * (so its min and max went missing).
 */
function rank(error: ParserError): number {
	if (missingToolResult(error.message)) return -1;
	if (error.code === 'unknown-component') return 0;
	if (error.code === 'type-mismatch') return 1;
	if (error.code === 'excess-args') return 2;
	return isMissing(error) ? 4 : 3;
}

/** One part's errors as one issue, worded after its most telling error. */
function describePart(errors: ParserError[]): OpenUIIssue {
	const best = errors.reduce((a, b) => (rank(b) < rank(a) ? b : a));
	const component = best.component || undefined;
	const { statementId } = best;
	const detail = errors.map((e) => e.message).join('\n');
	if (component && isMissing(best)) {
		const fields = [...new Set(errors.filter(isMissing).map((e) => fieldName(e.path)))];
		const title = `${component} is missing its ${joinWords(fields)}`;
		return { component, title, text: `${title}.`, detail, statementId };
	}
	let text: string;
	let title: string;
	// `@Tool(…)` found no result: its own words name the cause (“The “now” tool wasn’t called in this reply”).
	const missing = missingToolResult(best.message)?.text;
	if (missing)
		return { component, title: missing, text: plainMessage(missing), detail, statementId };
	switch (best.code) {
		case 'unknown-component':
			text = `${component ?? 'A component'} isn’t a component this chat can show.`;
			title = component ? `${component} isn’t available` : 'A component isn’t available';
			break;
		case 'type-mismatch': {
			// `/urls/0`: one entry of a list, named after the list ("each of its urls").
			const field = fieldName(best.path);
			const list = /^(.+?)\.\d+(?:\.|$)/.exec(field)?.[1];
			const what = list ? `each of its ${list}` : `its ${field}`;
			// lang-core's words: `field "/urls/0" expects string but got number`.
			const kinds = /expects (\w+) but got (\w+)/.exec(best.message);
			text = !field
				? plainMessage(best.message)
				: kinds
					? `${component ?? 'A part'} expects ${what} to be ${kindOf(kinds[1])}, but got ${kindOf(kinds[2])}.`
					: `${component ?? 'A part'} got the wrong kind of value for ${what}.`;
			title = component ? `Wrong kind of value in ${component}` : 'Wrong kind of value';
			break;
		}
		case 'excess-args':
			text = `${component ?? 'A part'} was given more values than it takes.`;
			title = component ? `Too many values for ${component}` : 'Too many values';
			break;
		default:
			text = plainMessage(best.message);
			title = component ? `${component} couldn’t be shown` : 'A part couldn’t be shown';
	}
	return { component, title, text, detail, statementId };
}

const isMissingResult = (error: ParserError) => missingToolResult(error.message) !== null;

/**
 * Turns parser and evaluation errors into one issue per failing part, so the
 * count is of distinct problems: a component's errors within one statement
 * are one issue, worded after the most telling one ("Stat is missing its
 * label and value"; `Slider("text")`'s wrong value, not also its missing
 * min and max). Errors not tied to a component are one issue per message.
 */
export function describeIssues(errors: ParserError[]): OpenUIIssue[] {
	const parts = new Map<string, ParserError[]>();
	for (const error of errors) {
		const key = error.component
			? `part:${error.statementId ?? ''}:${error.component}`
			: `text:${plainMessage(error.message)}`;
		const part = parts.get(key);
		if (part) part.push(error);
		else parts.set(key, [error]);
	}
	const issues: OpenUIIssue[] = [];
	const seen = new Set<string>();
	// A missing tool result first: it is the cause the summary should lead with.
	const order = (part: ParserError[]) => (part.some(isMissingResult) ? 0 : 1);
	const ordered = [...parts.values()].sort((a, b) => order(a) - order(b));
	for (const part of ordered) {
		const issue = describePart(part);
		// The same failure in several statements (`Foo(1)` twice) is listed once.
		const key = `${issue.component ?? ''}:${issue.text}`;
		if (seen.has(key)) continue;
		seen.add(key);
		issues.push(issue);
	}
	return issues;
}

/** "1 problem", "3 problems". */
export function countIssues(count: number): string {
	return `${count} ${count === 1 ? 'problem' : 'problems'}`;
}

/** "Sparkline isn’t available · 2 more problems": what went wrong first, and how much else did. */
export function summarizeIssues(issues: OpenUIIssue[]): string {
	const others = issues.length - 1;
	if (others < 1) return issues[0]?.title ?? '';
	return `${issues[0].title} · ${others} more ${others === 1 ? 'problem' : 'problems'}`;
}

/** The warning row's accessible name: "2 problems: Sparkline isn’t available and 1 more". */
export function issuesLabel(issues: OpenUIIssue[]): string {
	const others = issues.length - 1;
	const first = issues[0]?.title ?? '';
	return `${countIssues(issues.length)}: ${others < 1 ? first : `${first} and ${others} more`}`;
}

/** Statement starts: `name = …` / `$name = …` at the start of a line. */
const STATEMENT = /^\s*(\$?[A-Za-z_][\w]*)\s*=(?!=)/;

/**
 * The last statement the source starts (`pack` in `…\npack = Checklist([`):
 * while a program streams, the one still being written.
 */
export function lastStatementName(source: string): string | undefined {
	const lines = source.split(/\r?\n/);
	for (let i = lines.length - 1; i >= 0; i--) {
		const name = STATEMENT.exec(lines[i])?.[1];
		if (name) return name;
	}
	return undefined;
}

/**
 * The names the source assigns (`root`, `$price`, …). The parser lists a
 * `$variable` that is only used, never declared, with a null default; this
 * tells the two apart.
 */
export function statementNames(source: string): Set<string> {
	const names = new Set<string>();
	for (const line of source.split(/\r?\n/)) {
		const name = STATEMENT.exec(line)?.[1];
		if (name) names.add(name);
	}
	return names;
}

/** How far into a line a call may start before the line is shown from the call on. */
const LEAD = 24;

/**
 * The source line an issue points at: within its statement, the first line
 * calling its component (`Foo(` inside a multi-line `root = Col([…])`), else
 * the statement's first line. A call deep into a long line is shown from the
 * call on ("…Foo(1), Bar(2)])"). Undefined when the statement isn't found.
 */
export function issueLine(
	source: string,
	issue: Pick<OpenUIIssue, 'statementId' | 'component'>
): string | undefined {
	if (!issue.statementId) return undefined;
	const lines = source.split(/\r?\n/);
	const start = lines.findIndex((line) => STATEMENT.exec(line)?.[1] === issue.statementId);
	if (start === -1) return undefined;
	let end = lines.findIndex((line, i) => i > start && STATEMENT.test(line));
	if (end === -1) end = lines.length;
	const statement = lines.slice(start, end);
	if (issue.component) {
		const pattern = new RegExp(String.raw`\b${issue.component}\s*\(`);
		for (const raw of statement) {
			const line = raw.trim();
			const at = line.search(pattern);
			if (at === -1) continue;
			return at > LEAD ? `…${line.slice(at)}` : line;
		}
	}
	return statement[0].trim();
}
