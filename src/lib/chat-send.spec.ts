import { describe, expect, it } from 'vitest';
import { chatRequestBody, parseSkillCommand } from './chat-send.js';

describe('parseSkillCommand', () => {
	it('leaves ordinary text alone', () => {
		expect(parseSkillCommand('hello there')).toEqual({ text: 'hello there' });
	});

	it('splits off a leading skill command', () => {
		expect(parseSkillCommand('/skill pdf-tools summarize this')).toEqual({
			text: 'summarize this',
			skill: 'pdf-tools'
		});
	});

	it('fills in a prompt when only the command is given', () => {
		expect(parseSkillCommand('/skill pdf-tools')).toEqual({
			text: 'Use the pdf-tools skill.',
			skill: 'pdf-tools'
		});
	});
});

describe('chatRequestBody', () => {
	const message = { id: 'm2', role: 'user', parts: [] };

	it('sends the message alone when nothing else applies', () => {
		expect(chatRequestBody({ conversationId: 'c1', message, trigger: 'submit-message' })).toEqual({
			conversationId: 'c1',
			message
		});
	});

	it('branches a send from the message being edited', () => {
		expect(
			chatRequestBody({
				conversationId: 'c1',
				message,
				trigger: 'submit-message',
				branchFrom: 'm1'
			})
		).toEqual({ conversationId: 'c1', message, branchFrom: 'm1' });
	});

	it('branches a regenerate from the regenerated message, ignoring a pending edit', () => {
		expect(
			chatRequestBody({
				conversationId: 'c1',
				message,
				trigger: 'regenerate-message',
				messageId: 'm3',
				branchFrom: 'm1'
			})
		).toEqual({ conversationId: 'c1', message, branchFrom: 'm3' });
	});

	it('merges extras into a send and a regenerate', () => {
		const extras = { board: { selected: ['i1'] } };
		expect(
			chatRequestBody({ conversationId: 'c1', message, trigger: 'submit-message', extras })
		).toEqual({ conversationId: 'c1', message, board: { selected: ['i1'] } });
		expect(
			chatRequestBody({
				conversationId: 'c1',
				message,
				trigger: 'regenerate-message',
				messageId: 'm3',
				extras
			})
		).toEqual({ conversationId: 'c1', message, branchFrom: 'm3', board: { selected: ['i1'] } });
	});

	it('never lets extras override the core fields', () => {
		expect(
			chatRequestBody({
				conversationId: 'c1',
				message,
				trigger: 'submit-message',
				extras: { conversationId: 'other', message: 'x' }
			})
		).toEqual({ conversationId: 'c1', message });
	});
});
