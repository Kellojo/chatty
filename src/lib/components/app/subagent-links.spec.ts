import { describe, expect, it } from 'vitest';
import { codingSubagentHref } from './subagent-links.js';

describe('codingSubagentHref', () => {
	it('leads to the chat of the subagent the call started', () => {
		expect(codingSubagentHref('c1', 'task:1', { description: 'Review' })).toMatch(
			/\/chat\/c1\/subagent\?call=task%3A1$/
		);
	});

	it('leads nowhere for a subagent on another machine', () => {
		expect(codingSubagentHref('c1', 'task:1', { remote: true })).toBeNull();
	});
});
