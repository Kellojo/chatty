import { describe, expect, it } from 'vitest';
import { codingTurnContext } from './turn-context.js';

describe('codingTurnContext', () => {
	it('asks to prefer the Chatty tools with the first message only', () => {
		const first = codingTurnContext({ conversationId: 'c1', first: true, hasCanvas: false });
		expect(first).toMatch(/^\[Sent from Chatty, conversation_id "c1"\. .*prefer them.*\]$/);
		expect(first).toContain('skills, web search, memory');
		expect(first).toContain('web fetch tools are fine');
		expect(codingTurnContext({ conversationId: 'c1', first: false, hasCanvas: false })).toBe(
			'[Sent from Chatty, conversation_id "c1".]'
		);
	});

	it('points to the widget syntax with the first message only', () => {
		const first = codingTurnContext({ conversationId: 'c1', first: true, hasCanvas: false });
		expect(first).toContain('```openui');
		expect(first).toContain('name "interactive-ui-extras" and path "references/basics.md"');
		expect(first.split('\n')).toHaveLength(1);
		expect(
			codingTurnContext({ conversationId: 'c1', first: false, hasCanvas: true })
		).not.toContain('openui');
	});

	it('mentions the canvas once the chat has one', () => {
		const text = codingTurnContext({ conversationId: 'c1', first: false, hasCanvas: true });
		expect(text).toContain('This chat has a canvas');
		expect(text).toContain('html_render');
		expect(text.split('\n')).toHaveLength(1);
	});
});
