import { describe, expect, it } from 'vitest';
import { openuiFences, scanOpenUIUsage } from './usage.js';

const fence = (body: string, lang = 'openui') => `\`\`\`${lang}\n${body}\n\`\`\``;

describe('openuiFences', () => {
	it('finds openui and openui-lang fences, skipping other languages', () => {
		const md = [
			'Intro',
			fence('root = Col([])'),
			fence('const x = 1', 'ts'),
			fence('root = Row([])', 'openui-lang'),
			'~~~openui\nroot = Card([])\n~~~'
		].join('\n\n');
		expect(openuiFences(md)).toEqual(['root = Col([])', 'root = Row([])', 'root = Card([])']);
	});

	it('ignores an openui fence quoted inside a longer fence', () => {
		const md = '````markdown\n' + fence('root = Col([])') + '\n````';
		expect(openuiFences(md)).toEqual([]);
	});

	it('runs an unclosed fence to the end of the text', () => {
		expect(openuiFences('```openui\nroot = Col([])')).toEqual(['root = Col([])']);
	});
});

describe('scanOpenUIUsage', () => {
	it('counts rendered components, including ones inside @Each', () => {
		const usage = scanOpenUIUsage(
			fence(
				[
					'root = Col([a, b, list])',
					'$n = 3',
					'a = Text("Hi")',
					'b = Text("There")',
					'list = List(@Each(@Range(1, $n), "i", ListItem("Item " + i)))'
				].join('\n')
			)
		);
		expect(Object.fromEntries(usage)).toEqual({
			Col: { uses: 1, errors: 0 },
			Text: { uses: 2, errors: 0 },
			List: { uses: 1, errors: 0 },
			ListItem: { uses: 1, errors: 0 }
		});
	});

	it('attributes parser errors to the component, unknown ones included', () => {
		const usage = scanOpenUIUsage(
			fence('root = Col([w, x])\nw = Weather("Berlin")\nx = Sparkles(1)')
		);
		expect(usage.get('Weather')).toEqual({ uses: 0, errors: 1 });
		expect(usage.get('Sparkles')).toEqual({ uses: 0, errors: 1 });
		expect(usage.get('Col')).toEqual({ uses: 1, errors: 0 });
	});

	it('leaves unreachable statements, prose and plain code out', () => {
		expect(scanOpenUIUsage('Just text, no fences.').size).toBe(0);
		expect(scanOpenUIUsage(fence('this is not a program')).size).toBe(0);
		const usage = scanOpenUIUsage(fence('root = Col([a])\na = Text("x")\nb = Badge("unused")'));
		expect(usage.has('Badge')).toBe(false);
	});

	it('adds up across fences', () => {
		const md = `${fence('root = Col([Text("a")])')}\n\nand\n\n${fence('root = Col([Text("b")])')}`;
		expect(scanOpenUIUsage(md).get('Text')).toEqual({ uses: 2, errors: 0 });
	});
});
