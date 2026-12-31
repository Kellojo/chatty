import { describe, expect, it } from 'vitest';
import { foldNotes, logEntries, logTiming, replyText } from './run-log.js';
import type { PartLike } from './timeline.js';

const text = (t: string) => ({ type: 'text', text: t }) as PartLike;
const thought = (startedAt?: number, completedAt?: number) =>
	({
		type: 'reasoning',
		text: 'hm',
		...(startedAt === undefined ? {} : { providerMetadata: { t3: { startedAt, completedAt } } })
	}) as PartLike;
const tool = (toolName = 'run_command', input: unknown = {}): PartLike => ({
	type: 'dynamic-tool',
	toolName,
	input,
	output: {},
	state: 'output-available'
});
const types = (parts: PartLike[]) =>
	foldNotes(parts).map((b) => (b.type === 'content' ? b.item.part.type : b.type));
const logItems = (parts: PartLike[]) => {
	const log = foldNotes(parts).find((b) => b.type === 'log');
	return log?.type === 'log' ? log.items : [];
};

describe('foldNotes', () => {
	it('folds the notes and steps before the answer into one log', () => {
		expect(
			types([thought(), text('Looking.'), tool(), text('Fixing.'), tool(), text('Done.')])
		).toEqual(['log', 'text']);
	});

	it('keeps the newest note and its steps out of the log while the run goes on', () => {
		expect(types([text('Looking.'), tool(), text('Fixing.'), tool()])).toEqual([
			'log',
			'text',
			'activity'
		]);
	});

	it('folds a long run without notes, across the steps of a regular chat', () => {
		const step = [{ type: 'step-start' }, thought(), tool('web_search')];
		expect(types([...step, ...step, ...step, { type: 'step-start' }, text('Done.')])).toEqual([
			'log',
			'text'
		]);
		// Nothing to fold it above until the answer starts.
		expect(types([...step, ...step, ...step])).toEqual(['activity']);
	});

	it('leaves short runs without notes, and notes without steps, as they are', () => {
		expect(types([tool(), tool(), text('Done.')])).toEqual(['activity', 'text']);
		expect(types([text('One.'), text('Two.')])).toEqual(['text', 'text']);
	});

	it('keeps long and structured messages visible between two logs', () => {
		const run = [text('Looking.'), tool()];
		for (const shown of [
			'x'.repeat(501),
			'Plan:\n- one\n- two',
			'```\ncode\n```',
			'| a |\n| - |'
		]) {
			expect(types([...run, text(shown), text('Next.'), tool(), text('Done.')])).toEqual([
				'log',
				'text',
				'log',
				'text'
			]);
		}
	});

	it('keeps a checkpoint with changes visible and ignores bookkeeping parts', () => {
		const checkpoint = tool('checkpoint', { files: ['a.ts'] });
		expect(
			types([
				{ type: 'step-start' },
				text('Looking.'),
				{ type: 'step-start' },
				tool(),
				checkpoint,
				text('Done.')
			])
		).toEqual(['log', 'dynamic-tool', 'text']);
	});

	it('ignores a text that has not streamed yet', () => {
		expect(types([text('Looking.'), tool(), text('')])).toEqual(['text', 'activity', 'text']);
	});
});

describe('logEntries', () => {
	it('gives each note its steps, with leading thoughts under the first', () => {
		const entries = logEntries(
			logItems([thought(), text('One.'), tool(), text('Two.'), tool(), tool(), text('Done.')])
		);
		expect(entries.map((e) => [e.note, e.steps.length])).toEqual([
			['One.', 2],
			['Two.', 2]
		]);
	});

	it('keeps steps before the first note as a row of their own', () => {
		const entries = logEntries(logItems([tool(), text('One.'), tool(), text('Done.')]));
		expect(entries.map((e) => e.note)).toEqual([null, 'One.']);
	});
});

describe('logTiming', () => {
	it('spans the first and last recorded thought, and is unknown without them', () => {
		const items = (parts: PartLike[]) => parts.map((part, index) => ({ part, index }));
		expect(logTiming(items([thought(1000, 2000), tool(), thought(5000, 9000)]))).toEqual({
			startedAt: 1000,
			durationMs: 8000
		});
		expect(logTiming(items([thought(), tool(), thought()])).durationMs).toBeNull();
	});
});

describe('replyText', () => {
	it('leaves out the folded notes but keeps longer messages', () => {
		const plan = 'Plan:\n- one\n- two';
		const parts = [text('Looking.'), tool(), text(plan), text('Next.'), tool(), text('Done.')];
		expect(replyText({ role: 'assistant', parts })).toBe(`${plan}\n\nDone.`);
		expect(replyText({ role: 'user', parts: [text('Hi '), text('there')] })).toBe('Hi there');
	});
});
