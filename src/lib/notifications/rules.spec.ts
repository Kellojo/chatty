import { describe, expect, it } from 'vitest';
import type { CodingTaskStatus } from '$lib/coding-environments.js';
import type { Conversation } from '$lib/types.js';
import { DEFAULT_NOTIFICATION_TRIGGERS, type NotificationTriggers } from '$lib/user-settings.js';
import {
	attentionSummary,
	badgedFaviconSvg,
	codingStatusSnapshot,
	composeTitle,
	needsYouNotice,
	newlyNeedingYou,
	noticeForEvent,
	PRIVATE_NOTICE_TITLE
} from './rules.js';

function conv(id: string, overrides: Partial<Conversation> = {}): Conversation {
	return {
		id,
		kind: 'chat',
		origin: 'user',
		agentRun: null,
		title: `Chat ${id}`,
		providerId: null,
		modelId: null,
		systemPrompt: null,
		memoryEnabled: false,
		maxSteps: null,
		temperature: null,
		maxTokens: null,
		pinned: false,
		private: false,
		privateReason: null,
		agentId: null,
		settledAt: null,
		settledReason: null,
		snoozedUntil: null,
		wokeAt: null,
		coding: null,
		hasBoard: false,
		createdAt: 0,
		updatedAt: 0,
		...overrides
	};
}

function coding(id: string, status: CodingTaskStatus, overrides: Partial<Conversation> = {}) {
	return conv(id, {
		coding: { projectTitle: 'repo', status, runStartedAt: null, diff: null, pullRequest: null },
		...overrides
	});
}

function ctx(conversations: Conversation[], triggers: Partial<NotificationTriggers> = {}) {
	return {
		triggers: { ...DEFAULT_NOTIFICATION_TRIGGERS, ...triggers },
		conversation: (id: string) => conversations.find((c) => c.id === id)
	};
}

describe('noticeForEvent', () => {
	it('raises a reply notice for a finished chat reply', () => {
		const notice = noticeForEvent(
			{ type: 'chat.message_completed', conversationId: 'a' },
			ctx([conv('a')])
		);
		expect(notice).toMatchObject({
			kind: 'reply',
			title: 'Chat a',
			url: '/chat/a',
			tag: 'chat:a',
			conversationId: 'a'
		});
	});

	it('falls back to a generic title for unknown or untitled chats', () => {
		expect(
			noticeForEvent({ type: 'chat.message_completed', conversationId: 'x' }, ctx([]))?.title
		).toBe('New chat');
		expect(
			noticeForEvent(
				{ type: 'chat.message_completed', conversationId: 'a' },
				ctx([conv('a', { title: '' })])
			)?.title
		).toBe('New chat');
	});

	it('leaves coding task replies to coding.thread.finished', () => {
		expect(
			noticeForEvent(
				{ type: 'chat.message_completed', conversationId: 'c' },
				ctx([coding('c', 'idle')])
			)
		).toBeNull();
	});

	it('respects the replies trigger', () => {
		expect(
			noticeForEvent(
				{ type: 'chat.message_completed', conversationId: 'a' },
				ctx([conv('a')], { replies: false })
			)
		).toBeNull();
	});

	it('maps coding run outcomes to finished/failed and skips interruptions', () => {
		const base = { type: 'coding.thread.finished', conversationId: 'c', branch: null } as const;
		const c = ctx([coding('c', 'idle')]);
		expect(noticeForEvent({ ...base, status: 'completed', prUrl: null }, c)).toMatchObject({
			kind: 'finished',
			body: 'Coding task finished'
		});
		expect(noticeForEvent({ ...base, status: 'completed', prUrl: 'https://x' }, c)?.body).toBe(
			'Coding task finished, pull request ready'
		);
		expect(noticeForEvent({ ...base, status: 'failed', prUrl: null }, c)?.kind).toBe('failed');
		expect(noticeForEvent({ ...base, status: 'interrupted', prUrl: null }, c)).toBeNull();
		expect(
			noticeForEvent(
				{ ...base, status: 'completed', prUrl: null },
				ctx([], { codingFinished: false })
			)
		).toBeNull();
	});

	it('reports finished and failed agent runs, each by its own trigger', () => {
		const event = (status: 'success' | 'failed') =>
			({ type: 'agent.run.finished', agentId: 'ag', runId: 'r1', status }) as const;
		expect(noticeForEvent(event('success'), ctx([]))).toMatchObject({
			kind: 'finished',
			url: '/agents/ag/runs/r1',
			agentId: 'ag'
		});
		expect(noticeForEvent(event('success'), ctx([], { agentAlerts: false }))).toBeNull();
		expect(noticeForEvent(event('failed'), ctx([], { agentAlerts: false }))?.kind).toBe('failed');
		expect(noticeForEvent(event('failed'), ctx([], { failures: false }))).toBeNull();
	});

	it('says what an agent reported, and nothing for a quiet run', () => {
		const base = {
			type: 'agent.run.finished',
			agentId: 'ag',
			runId: 'r1',
			status: 'success'
		} as const;
		const text = { title: 'New low', message: '€1,780 for 2' };
		expect(
			noticeForEvent({ ...base, alert: { kind: 'alert', text }, quiet: false }, ctx([]))
		).toMatchObject({ kind: 'alert', body: 'New low\n€1,780 for 2' });
		expect(noticeForEvent({ ...base, alert: { kind: 'alert', text: null } }, ctx([]))?.body).toBe(
			'An agent has something for you'
		);
		expect(noticeForEvent({ ...base, alert: { kind: 'unreported' } }, ctx([]))?.body).toContain(
			"didn't say"
		);
		expect(
			noticeForEvent({ ...base, alert: { kind: 'nothing-new' }, quiet: true }, ctx([]))
		).toBeNull();
		expect(noticeForEvent({ ...base, status: 'failed', quiet: true }, ctx([]))).toBeNull();
		expect(
			noticeForEvent({ ...base, alert: { kind: 'unreported' }, prUrl: 'https://x' }, ctx([]))?.body
		).toContain('Pull request ready');
		expect(noticeForEvent({ ...base, prUrl: 'https://x' }, ctx([]))?.body).toContain(
			'pull request'
		);
	});

	it("leaves the end of an agent's coding task to the run event", () => {
		for (const status of ['completed', 'failed'] as const) {
			expect(
				noticeForEvent(
					{
						type: 'coding.thread.finished',
						conversationId: 'c',
						branch: null,
						prUrl: null,
						status,
						agentRunId: 'r1'
					},
					ctx([coding('c', 'idle')])
				)
			).toBeNull();
		}
	});

	it("drops an alert's text for a private chat", () => {
		const notice = noticeForEvent(
			{
				type: 'agent.run.finished',
				agentId: 'ag',
				runId: 'r1',
				status: 'success',
				conversationId: 'p',
				visible: true,
				alert: { kind: 'alert', text: { title: 'Divorce', message: 'papers' } }
			},
			ctx([conv('p', { private: true })])
		);
		expect(notice).toMatchObject({ kind: 'alert', title: PRIVATE_NOTICE_TITLE });
		expect(JSON.stringify(notice)).not.toContain('Divorce');
	});

	it('leaves replies from agent run turns to the run events', () => {
		expect(
			noticeForEvent(
				{ type: 'chat.message_completed', conversationId: 'a', agentRunId: 'r1' },
				ctx([conv('a')])
			)
		).toBeNull();
	});

	it('raises a needs-you notice when an agent run asks a question', () => {
		const event = {
			type: 'agent.run.awaiting_input',
			agentId: 'ag',
			runId: 'r1',
			conversationId: 'd',
			question: 'Which branch?'
		} as const;
		expect(noticeForEvent(event, ctx([]))).toEqual({
			kind: 'needs-you',
			tag: 'chat:d',
			title: 'Agent',
			body: 'An agent needs your input',
			url: '/chat/d',
			conversationId: 'd',
			agentId: 'ag'
		});
		expect(noticeForEvent(event, ctx([], { needsYou: false }))).toBeNull();
	});

	it('skips finished events for questions and dismissed runs', () => {
		for (const status of ['awaiting_input', 'dismissed', 'running'] as const) {
			const event = {
				type: 'agent.run.finished',
				agentId: 'ag',
				runId: 'r1',
				status,
				conversationId: 'd',
				visible: true
			} as const;
			expect(noticeForEvent(event, ctx([], { agentAlerts: true }))).toBeNull();
		}
	});

	it('points finished dispatched runs at their chat', () => {
		const base = { type: 'agent.run.finished', agentId: 'ag', runId: 'r1' } as const;
		expect(
			noticeForEvent(
				{ ...base, status: 'success', conversationId: 'd', visible: true },
				ctx([], { agentAlerts: true })
			)
		).toMatchObject({ kind: 'finished', url: '/chat/d', tag: 'chat:d', conversationId: 'd' });
		expect(
			noticeForEvent({ ...base, status: 'failed', conversationId: 'd', visible: true }, ctx([]))
		).toMatchObject({ kind: 'failed', url: '/chat/d', tag: 'chat:d' });
		// A background run keeps pointing at its run page.
		expect(
			noticeForEvent(
				{ ...base, status: 'success', conversationId: 'h', visible: false },
				ctx([], { agentAlerts: true })
			)
		).toMatchObject({ url: '/agents/ag/runs/r1', tag: 'agent-run:r1', conversationId: null });
	});

	it('ignores unrelated events', () => {
		expect(noticeForEvent({ type: 'skills.changed' }, ctx([]))).toBeNull();
	});
	it('says nothing about a private chat: fixed title and body, no agent to name', () => {
		const secret = conv('p', { title: 'Divorce lawyer shortlist', private: true });
		const reply = noticeForEvent(
			{ type: 'chat.message_completed', conversationId: 'p' },
			ctx([secret])
		);
		expect(reply).toEqual({
			kind: 'reply',
			tag: 'chat:p',
			title: PRIVATE_NOTICE_TITLE,
			body: 'New reply',
			url: '/chat/p',
			conversationId: 'p'
		});
		const question = noticeForEvent(
			{
				type: 'agent.run.awaiting_input',
				agentId: 'ag',
				runId: 'r1',
				conversationId: 'p',
				question: 'Which one?'
			},
			ctx([secret])
		);
		expect(question).toEqual({
			kind: 'needs-you',
			tag: 'chat:p',
			title: PRIVATE_NOTICE_TITLE,
			body: 'Waiting for your input',
			url: '/chat/p',
			conversationId: 'p'
		});
		// A background run of a private chat: its run page, still without names.
		const finished = noticeForEvent(
			{
				type: 'agent.run.finished',
				agentId: 'ag',
				runId: 'r1',
				status: 'failed',
				conversationId: 'p',
				visible: false
			},
			ctx([secret])
		);
		expect(finished).toMatchObject({ title: PRIVATE_NOTICE_TITLE, body: 'Something failed' });
		expect(finished).not.toHaveProperty('agentId');
		expect(JSON.stringify([reply, question, finished])).not.toContain('Divorce');
	});

	it('keeps a private coding task out of its needs-you notice', () => {
		const notice = needsYouNotice(
			coding('c', 'awaiting_input', { title: 'Secret', private: true })
		);
		expect(notice).toMatchObject({ title: PRIVATE_NOTICE_TITLE, url: '/chat/c' });
	});
});

describe('newlyNeedingYou', () => {
	it('reports tasks that just moved into awaiting_input or appeared waiting', () => {
		const before = codingStatusSnapshot([coding('a', 'running'), coding('b', 'awaiting_input')]);
		const after = [
			coding('a', 'awaiting_input'),
			coding('b', 'awaiting_input'),
			coding('new', 'awaiting_input')
		];
		expect(newlyNeedingYou(before, after).map((c) => c.id)).toEqual(['a', 'new']);
	});

	it('ignores settled tasks', () => {
		const before = codingStatusSnapshot([coding('a', 'running')]);
		expect(newlyNeedingYou(before, [coding('a', 'awaiting_input', { settledAt: 1 })])).toEqual([]);
	});
});

describe('attentionSummary', () => {
	it('counts unread chats and waiting tasks, excluding the open and settled ones', () => {
		const conversations = [
			conv('a'),
			conv('b'),
			conv('settled', { settledAt: 1 }),
			coding('t', 'awaiting_input'),
			coding('busy', 'running')
		];
		expect(attentionSummary(conversations, ['a', 'b', 'settled'], 'b')).toEqual({
			count: 2,
			level: 'needs-you'
		});
		expect(attentionSummary([conv('a')], ['a'], null)).toEqual({ count: 1, level: 'unread' });
		expect(attentionSummary([conv('a')], [], null)).toEqual({ count: 0, level: 'none' });
		const asking = conv('d', {
			origin: 'dispatch',
			agentRun: { id: 'r', status: 'awaiting_input' }
		});
		expect(attentionSummary([asking], [], null)).toEqual({ count: 1, level: 'needs-you' });
	});
});

describe('composeTitle', () => {
	it('prefixes the count and alternates with the flash label', () => {
		expect(composeTitle('Chatty', 0, null)).toBe('Chatty');
		expect(composeTitle('Chatty', 3, null)).toBe('(3) Chatty');
		expect(composeTitle('Chatty', 3, { label: 'New reply', on: true })).toBe('● New reply');
		expect(composeTitle('Chatty', 3, { label: 'New reply', on: false })).toBe('(3) Chatty');
	});
});

describe('badgedFaviconSvg', () => {
	it('adds a dot just before the closing tag', () => {
		const out = badgedFaviconSvg('<svg><rect/></svg>', '#f00');
		expect(out).toMatch(/^<svg><rect\/><circle [^>]*fill="#f00"[^>]*\/><\/svg>$/);
	});
});
