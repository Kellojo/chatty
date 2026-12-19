import { describe, expect, it } from 'vitest';
import { replyStatus } from './reply-status.js';

describe('replyStatus', () => {
	const parts = [
		{ type: 'text', text: 'Reading the code.\n\nThe Today mockup is drafted.' },
		{
			type: 'dynamic-tool',
			toolName: 'mcp__chatty-local__canvas_set_html',
			state: 'input-available',
			input: { title: 'Today - mobile', html: '<p></p>' }
		}
	];

	it('shows the running step and the newest paragraph while streaming', () => {
		expect(replyStatus(parts, true)).toEqual({
			activity: 'Write canvas page · Today - mobile',
			text: 'The Today mockup is drafted.'
		});
	});

	it('shows the last text block and no step once done', () => {
		const done = [...parts.slice(0, 1), { ...parts[1], state: 'output-available' }];
		expect(replyStatus(done, false)).toEqual({
			activity: null,
			text: 'Reading the code.\n\nThe Today mockup is drafted.'
		});
	});

	it('has no step when the last part is finished or is text', () => {
		expect(replyStatus([{ type: 'text', text: 'Thinking it over' }], true).activity).toBeNull();
		expect(replyStatus([], true)).toEqual({ activity: null, text: '' });
	});
});
