import { describe, expect, it } from 'vitest';
import {
	countIssues,
	describeIssues,
	issueLine,
	issuesLabel,
	missingToolResult,
	statementNames,
	summarizeIssues
} from './issues.js';

describe('describeIssues', () => {
	it('merges the missing props of one component into one part', () => {
		const issues = describeIssues([
			{
				code: 'missing-required',
				component: 'Stat',
				path: '/label',
				statementId: 'a',
				message: 'x'
			},
			{
				code: 'missing-required',
				component: 'Stat',
				path: '/value',
				statementId: 'a',
				message: 'y'
			}
		]);
		expect(issues).toEqual([
			{
				component: 'Stat',
				title: 'Stat is missing its label and value',
				text: 'Stat is missing its label and value.',
				detail: 'x\ny',
				statementId: 'a'
			}
		]);
	});

	it('words a missing @Tool result after its cause, and leads with it', () => {
		const message =
			'Evaluating prop "data" on Weather failed: @Tool threw: The “now” tool wasn’t called in this reply';
		const issues = describeIssues([
			{ code: 'unknown-component', component: 'Sparkline', statementId: 's', message: 'x' },
			{ code: 'runtime-error', component: 'Weather', statementId: 'w', message }
		]);
		expect(issues[0].title).toBe('The “now” tool wasn’t called in this reply');
		expect(issues[0].text).toBe('The “now” tool wasn’t called in this reply.');
		expect(issues[0].detail).toBe(message);
		expect(summarizeIssues(issues)).toBe(
			'The “now” tool wasn’t called in this reply · 1 more problem'
		);
	});

	it('reads the prop and cause off a missing @Tool result', () => {
		expect(
			missingToolResult(
				'Evaluating prop "data" on Clock failed: @Tool threw: The “now” tool wasn’t called in this reply'
			)
		).toEqual({ prop: 'data', text: 'The “now” tool wasn’t called in this reply' });
		expect(missingToolResult('@Tool threw: The “now” tool wasn’t called in this reply')).toEqual({
			text: 'The “now” tool wasn’t called in this reply'
		});
		expect(missingToolResult('Evaluating prop "data" on Clock failed: boom')).toBeNull();
	});

	it('names a part’s cause, not its knock-on errors, as one issue', () => {
		// `worse = Slider("not a number")`: the text took the value's place, so min and max went missing.
		const issues = describeIssues([
			{
				code: 'type-mismatch',
				component: 'Slider',
				path: '/value',
				statementId: 'worse',
				message: 'a'
			},
			{
				code: 'missing-required',
				component: 'Slider',
				path: '/min',
				statementId: 'worse',
				message: 'b'
			},
			{
				code: 'missing-required',
				component: 'Slider',
				path: '/max',
				statementId: 'worse',
				message: 'c'
			}
		]);
		expect(issues).toEqual([
			{
				component: 'Slider',
				title: 'Wrong kind of value in Slider',
				text: 'Slider got the wrong kind of value for its value.',
				detail: 'a\nb\nc',
				statementId: 'worse'
			}
		]);
	});

	it('keeps the same component in different statements apart', () => {
		const issues = describeIssues([
			{ code: 'excess-args', component: 'Stat', statementId: 'a', message: 'x' },
			{
				code: 'missing-required',
				component: 'Stat',
				path: '/value',
				statementId: 'b',
				message: 'y'
			}
		]);
		expect(issues.map((issue) => issue.title)).toEqual([
			'Too many values for Stat',
			'Stat is missing its value'
		]);
	});

	it('falls back to the first clause of the parser’s message', () => {
		const [issue] = describeIssues([
			{ code: 'runtime-error', message: 'something broke — details for the model' }
		]);
		expect(issue.text).toBe('Something broke.');
	});
});

describe('summarizeIssues', () => {
	it('says what went wrong first and counts the rest', () => {
		const issues = describeIssues([
			{ code: 'unknown-component', component: 'Sparkline', message: 'x' },
			{ code: 'excess-args', component: 'Stat', message: 'y' },
			{ code: 'runtime-error', message: 'z' }
		]);
		expect(summarizeIssues(issues.slice(0, 1))).toBe('Sparkline isn’t available');
		expect(summarizeIssues(issues.slice(0, 2))).toBe('Sparkline isn’t available · 1 more problem');
		expect(summarizeIssues(issues)).toBe('Sparkline isn’t available · 2 more problems');
		expect(issuesLabel(issues.slice(0, 1))).toBe('1 problem: Sparkline isn’t available');
		expect(issuesLabel(issues)).toBe('3 problems: Sparkline isn’t available and 2 more');
	});

	it('falls back to a generic title without a component', () => {
		const issues = describeIssues([{ code: 'runtime-error', message: 'z' }]);
		expect(summarizeIssues(issues)).toBe('A part couldn’t be shown');
	});
});

describe('issueLine', () => {
	const source = 'root = Col([\n  Text("ok"),\n  Foo(1)\n])\nspark = Sparkline(1)';

	it('finds the line calling the component within its statement', () => {
		expect(issueLine(source, { statementId: 'root', component: 'Foo' })).toBe('Foo(1)');
		expect(issueLine(source, { statementId: 'spark', component: 'Sparkline' })).toBe(
			'spark = Sparkline(1)'
		);
	});

	it('starts a long line at the call', () => {
		const line = 'root = Col([Text("Kept"), Sparkline("nope"), Foo(1)])';
		expect(issueLine(line, { statementId: 'root', component: 'Foo' })).toBe('…Foo(1)])');
		expect(issueLine(line, { statementId: 'root', component: 'Col' })).toBe(line);
	});

	it('falls back to the statement’s first line, or nothing', () => {
		expect(issueLine(source, { statementId: 'root' })).toBe('root = Col([');
		expect(issueLine(source, { statementId: 'missing' })).toBeUndefined();
		expect(issueLine(source, {})).toBeUndefined();
	});
});

describe('countIssues', () => {
	it('counts in words', () => {
		expect(countIssues(1)).toBe('1 problem');
		expect(countIssues(3)).toBe('3 problems');
	});
});

describe('statementNames', () => {
	it('lists the names the source assigns, not the ones it only uses', () => {
		const names = statementNames('root = Col([Checkbox($agree)])\n  $price = 20\nx == 1');
		expect([...names]).toEqual(['root', '$price']);
	});
});
