import { describe, expect, it } from 'vitest';
import type { ModelMessage } from 'ai';
import { pruneBrowserSnapshots } from './history.js';

const page = (
	lead: string,
	title: string,
	body = '- main [ref=e1]:\n' + '  - text: x\n'.repeat(80)
) => `${lead}\nPage: ${title} — https://example.com/\n\n${body}`;

function step(id: string, toolName: string, text: string): ModelMessage[] {
	return [
		{
			role: 'assistant',
			content: [{ type: 'tool-call', toolCallId: id, toolName, input: {} }]
		},
		{
			role: 'tool',
			content: [
				{
					type: 'tool-result',
					toolCallId: id,
					toolName,
					output: { type: 'content', value: [{ type: 'text', text }] }
				}
			]
		}
	];
}

function outputOf(messages: ModelMessage[], index: number): string {
	const m = messages[index] as Extract<ModelMessage, { role: 'tool' }>;
	const part = m.content[0] as Extract<(typeof m.content)[number], { type: 'tool-result' }>;
	const out = part.output;
	if (out.type === 'text') return out.value;
	if (out.type === 'content')
		return out.value.map((p) => (p.type === 'text' ? p.text : '')).join('');
	return '';
}

describe('pruneBrowserSnapshots', () => {
	const user: ModelMessage = { role: 'user', content: 'go' };

	it('keeps only the latest full page and the changes after it', () => {
		const messages = [
			user,
			...step('1', 'browser_open', page('Opened.', 'First')),
			...step('2', 'browser_open', page('Opened.', 'Second')),
			...step(
				'3',
				'browser_click',
				page('Clicked.', 'Second', 'Changes since the last snapshot: none.')
			)
		];
		const out = pruneBrowserSnapshots(messages);
		expect(outputOf(out, 2)).toBe(
			'Opened.\nPage: First — https://example.com/\n' +
				'[Older page snapshot removed to save context: a later snapshot replaces it, and its refs may no longer work.]'
		);
		expect(outputOf(out, 4)).toBe(page('Opened.', 'Second'));
		expect(outputOf(out, 6)).toContain('Changes since the last snapshot');
		// Already pruned: nothing left to change, so the same array comes back.
		expect(pruneBrowserSnapshots(out)).toBe(out);
	});

	it('leaves other tools and a single page alone', () => {
		const messages = [
			user,
			...step('1', 'fetch', page('Fetched.', 'A')),
			...step('2', 'browser_open', page('Opened.', 'B'))
		];
		expect(pruneBrowserSnapshots(messages)).toBe(messages);
	});

	it('does not count one element as a whole page', () => {
		const messages = [
			user,
			...step('1', 'browser_open', page('Opened.', 'A')),
			...step('2', 'browser_snapshot', page('', 'A', 'Only element e5:\n- list [ref=e5]'))
		];
		expect(pruneBrowserSnapshots(messages)).toBe(messages);
	});
});
