import { describe, expect, it } from 'vitest';
import { createParser, evaluate, type ElementNode } from '@openuidev/lang-core';
import { OPENUI_ROOT, openuiLibrary } from '$lib/openui/library.js';
import { isActionPlan, safeUrl } from './context.js';

describe('safeUrl', () => {
	it('accepts absolute http(s) URLs, normalized', () => {
		expect(safeUrl('https://example.com/a?b=1')).toBe('https://example.com/a?b=1');
		expect(safeUrl('  HTTP://Example.com ')).toBe('http://example.com/');
	});

	it.each([
		'javascript:alert(1)',
		'JavaScript:alert(1)',
		' javascript:alert(1)',
		'\u0001javascript:alert(1)',
		'java\tscript:alert(1)',
		'java\nscript:alert(1)',
		'javascript://example.com/%0Aalert(1)',
		'data:text/html,<script>alert(1)</script>',
		'vbscript:msgbox(1)',
		'file:///etc/passwd',
		'blob:https://example.com/x',
		'mailto:someone@example.com',
		'//evil.example/path',
		'/settings',
		'example.com',
		''
	])('rejects %j', (url) => {
		expect(safeUrl(url)).toBeNull();
	});

	it('rejects non-strings', () => {
		expect(safeUrl(null)).toBeNull();
		expect(safeUrl({ href: 'https://example.com' })).toBeNull();
	});
});

describe('actions in a program', () => {
	const parser = createParser(openuiLibrary.toJSONSchema(), OPENUI_ROOT);

	it('evaluate to inert plans, so rendering a program fires nothing', () => {
		// An action outside a Button's action prop, and one bound to a name, are values only.
		const result = parser.parse(
			'root = Col([Text(go), Button("Open", go)])\ngo = Action([@OpenUrl("javascript:alert(1)"), @ToAssistant("hi")])'
		);
		const root = result.root as ElementNode;
		const button = (root.props.children as ElementNode[])[1];
		const plan = evaluate(button.props.action as never, {
			getState: () => null,
			resolveRef: () => null
		});
		expect(isActionPlan(plan)).toBe(true);
		// The URL is kept as written: the renderer filters it with safeUrl on click.
		expect(plan).toMatchObject({
			steps: [
				{ type: 'open_url', url: 'javascript:alert(1)' },
				{ type: 'continue_conversation', message: 'hi' }
			]
		});
	});
});
