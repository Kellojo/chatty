import { describe, expect, it } from 'vitest';
import { fileCards, unshownDocuments } from './paperless-file.js';

const call = (result: unknown, extra: object = {}) => ({
	type: 'dynamic-tool',
	toolName: 'paperless_file',
	state: 'output-available',
	output: { content: [{ type: 'text', text: JSON.stringify(result) }], isError: false },
	...extra
});
const ticket = { name: 'Zürich ticket.pdf', path: 'downloads/Z_rich_ticket.pdf' };
const text = (value: string) => ({ type: 'text', text: value });

describe('unshownDocuments', () => {
	it('finds a fetched document once, however often it was fetched', () => {
		expect(unshownDocuments([call(ticket), call(ticket), text('Here it is.')])).toEqual([ticket]);
	});

	it('leaves out one the reply shows itself', () => {
		expect(unshownDocuments([call(ticket), text(fileCards([ticket]))])).toEqual([]);
	});

	it('ignores other tools, failed and unfinished calls', () => {
		const parts = [
			call(ticket, { toolName: 'paperless_read' }),
			call(ticket, { state: 'input-available' }),
			call(ticket, { output: { content: [{ type: 'text', text: 'error: x' }], isError: true } }),
			call({ note: 'no path' }),
			call(ticket, { output: undefined })
		];
		expect(unshownDocuments(parts)).toEqual([]);
	});
});
