import { describe, expect, it } from 'vitest';
import { markdownToShareText as convert } from './share-text';

describe('markdownToShareText', () => {
	it.each([
		['**bold** and *italic* and ~~gone~~', '*bold* and _italic_ and ~gone~'],
		['***both***', '_*both*_'],
		['# A **big** title\n\nText', '*A big title*\n\nText'],
		['`a*b*c` stays', '`a*b*c` stays'],
		['snake_case_name and 2 * 3 * 4', 'snake_case_name and 2 * 3 * 4'],
		['Tom &amp; Ann &lt;3', 'Tom & Ann <3'],
		['one\\\ntwo<br>three', 'one\ntwo\nthree'],
		['a\n\n---\n\nb', 'a\n\n———\n\nb'],
		['> quoted\n> **more**', '> quoted\n> *more*'],
		['```js\nconst a = **b**;\n```', '```\nconst a = **b**;\n```'],
		['```mermaid\ngraph TD\n```', '[Diagram]']
	])('converts %j', (markdown, text) => {
		expect(convert(markdown)).toBe(text);
	});

	it('writes out links, without ones only the user can open', () => {
		expect(convert('[Docs](https://a.example/x)')).toBe('Docs (https://a.example/x)');
		expect(convert('https://a.example/x')).toBe('https://a.example/x');
		expect(convert('[Notes](/api/private)')).toBe('Notes');
		expect(convert('[me@a.example](mailto:me@a.example)')).toBe('me@a.example');
		expect(convert('![Cat](/api/image?x=1) ![Dog](https://a.example/d.png)')).toBe(
			'[Cat] Dog (https://a.example/d.png)'
		);
	});

	it('keeps lists, nested and with checkboxes', () => {
		expect(convert('- a\n  - **b**\n- c')).toBe('- a\n  - *b*\n- c');
		expect(convert('3. a\n4. b')).toBe('3. a\n4. b');
		expect(convert('- [ ] open\n- [x] done')).toBe('☐ open\n☑ done');
		expect(convert('- a\n\n- b')).toBe('- a\n- b');
	});

	it('turns each table row into a block titled by its first cell', () => {
		const table =
			'| Hotel | Price | Rating |\n|---|---|---|\n| **Alpha** | €120 | 4.5 |\n| Beta | | 4.1 |';
		expect(convert(table)).toBe('*Alpha*\n- Price: €120\n- Rating: 4.5\n\n*Beta*\n- Rating: 4.1');
		expect(convert('| Item |\n|---|\n| Milk |\n| Bread |')).toBe('*Item*\n- Milk\n- Bread');
	});

	it('simplifies easy math and keeps the rest as LaTeX', () => {
		expect(convert('$$x^2 \\times 3$$')).toBe('x² × 3');
		expect(convert('$$\\frac{a_1}{b_1}$$')).toBe('\\frac{a_1}{b_1}');
		expect(convert('It costs $5 to $10')).toBe('It costs $5 to $10');
	});

	it('says what a widget says', () => {
		const ui = (program: string) => convert(`\`\`\`openui\n${program}\n\`\`\``);
		expect(
			ui('root = Col([Title("Plan"), Text("Go **now**"), Table(["A", "B"], [["x", 1]])])')
		).toBe('*Plan*\n\nGo *now*\n\n*x*\n- B: 1');
		expect(
			ui(
				'root = Col([Email([{draft: true, to: ["Ana <a@b.example>"], subject: "Hi", body: "Hello"}])])'
			)
		).toBe('To: Ana <a@b.example>\nSubject: Hi\n\nHello');
		expect(ui('root = Col([Links(["https://a.example"])])')).toBe(
			'*Sources*\n1. https://a.example'
		);
		expect(
			ui(
				'root = Col([Flights([{legs: [{from: "Berlin (BER)", to: "LIS", depart: "2026-12-18T22:10", arrive: "2026-12-18T23:55", airline: "TAP", flight: "TP 543", stops: 0}], price: "€189"}], "Options")])'
			)
		).toMatch(
			/^\*Options\*\n- Berlin \(BER\) → LIS · .*22:10 – 23:55 · TAP TP 543 · Direct\n {2}€189$/
		);
		expect(ui('root = Col([Button("Go")])')).toBe('[Interactive content]');
		expect(ui('((')).toBe('[Interactive content]');
	});
});
